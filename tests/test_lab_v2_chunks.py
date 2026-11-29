import copy
import gzip
import unittest

from lab_v2.chunks import pack, verify, decode, digest, select_chunks, OfflineRunStore, NAMESPACE
from lab_v2.sizing import load_plan, geometry


def fixture(model='ecmwf_ifs', count=5, nx=7, ny=5, run=0):
    step = 3 if model == 'ecmwf_ifs' else 1
    return dict(model_id=model, model_run_at=run, stage='synthetic-fixture-not-weather',
                grid=dict(west=100, north=8, step=.1 if model == 'ecmwf_ifs' else .25, nx=nx, ny=ny),
                frames=[dict(start=run+t*step*3600, time=run+(t+1)*step*3600,
                             rain_mm=[None if i == 3 else float(i+t) for i in range(nx*ny)],
                             u=[-i/7 for i in range(nx*ny)], v=[i/13 for i in range(nx*ny)]) for t in range(count)])


class ChunkTests(unittest.TestCase):
    def test_both_final_cadences_reassemble_irregular_spatial_temporal_edges(self):
        for model, frames in [('ecmwf_ifs', 40), ('gfs_global', 120)]:
            d = fixture(model, frames); m, objects = pack(d, tile_cells=4)
            self.assertEqual(m['intervals'][-1]['time'], 120*3600)
            restored = [{f: [None]*35 for f in ('rain_mm','u','v')} for _ in range(frames)]
            for c in m['chunks']:
                values = decode(objects[c['key']], c['count']); offset = 0
                for t in range(c['first'], c['first']+c['frames']):
                    for field in ('rain_mm','u','v'):
                        for y in range(c['y'], c['y']+c['height']):
                            for x in range(c['x'], c['x']+c['width']):
                                restored[t][field][y*7+x] = values[offset]; offset += 1
            for t, frame in enumerate(d['frames']):
                for field in restored[t]:
                    for before, after in zip(frame[field], restored[t][field]):
                        if before is None: self.assertIsNone(after)
                        else: self.assertAlmostEqual(before, after, places=5)
            self.assertEqual(restored[0]['rain_mm'][0], 0)
            self.assertIsNone(m['probability'])

    def test_cached_three_hour_gfs_is_not_relabelled_hourly(self):
        d = fixture('gfs_global', 1); d['frames'][0]['time'] = 10800
        m, _ = pack(d)
        self.assertEqual(m['intervals'], [{'start':0, 'time':10800}])
        self.assertEqual(len(m['chunks']), 1)

    def test_rain_units_and_native_resolution_cannot_be_silently_changed(self):
        for units in ('mm/h','dBZ','percent','mm/3h'):
            d=fixture('gfs_global');d['units']={'rain_mm':units}
            with self.assertRaises(ValueError):pack(d)
        d=fixture();d['native_grid_degrees']=.25
        with self.assertRaises(ValueError):pack(d)

    def test_viewport_time_selection_avoids_other_tiles_and_frames(self):
        m, _ = pack(fixture(), tile_cells=4, frames_per_chunk=2)
        selected = select_chunks(m, [100,7.99,100.01,8], 2)
        self.assertEqual(len(selected), 1); self.assertIn('t2-y0-x0', selected[0])
        self.assertEqual(select_chunks(m, [82,-6,83,-5], 2), [])
        self.assertEqual(len(select_chunks(m,[100,7.6,100.6,8],4)),4)
        self.assertEqual(len(select_chunks(m,[100.35,7.99,100.35,8],2)),2) # interpolation halo across tile edges
        with self.assertRaises(ValueError): select_chunks(m,[100,7,101,8],99)

    def test_corrupt_truncated_duplicate_and_missing_chunks_fail_closed(self):
        m, objects = pack(fixture(), tile_cells=4); key = m['chunks'][0]['key']
        for body in (b'corrupt', objects[key][:-1]):
            bad = dict(objects); bad[key] = body
            with self.assertRaises(ValueError): verify(m,bad)
        bad = copy.deepcopy(m); bad['chunks'].append(copy.deepcopy(bad['chunks'][0]))
        with self.assertRaises(ValueError): verify(bad,objects)
        bad = copy.deepcopy(m); removed = bad['chunks'].pop(); missing=dict(objects); del missing[removed['key']]
        with self.assertRaises(ValueError): verify(bad,missing)
        bad = copy.deepcopy(m); bad['chunks'][0]['key']='public/data/forecast.bin'
        with self.assertRaises(ValueError): verify(bad,objects)

    def test_bounded_decode_rejects_bomb_concatenation_and_nonfinite_data(self):
        for body in (gzip.compress(b'x'*100000), gzip.compress(b'12345')+gzip.compress(b'12345')):
            with self.assertRaises(ValueError): decode(body,1)
        for value in (float('nan'), float('inf'), True):
            d=fixture(); d['frames'][0]['rain_mm'][0]=value
            with self.assertRaises(ValueError): pack(d)
        d=fixture(); d['frames'][1]['start']+=1
        with self.assertRaises(ValueError): pack(d)

    def test_native_full_domain_chunk_geometry_remains_within_bounds(self):
        p=load_plan()
        self.assertEqual(geometry(p,'ecmwf_ifs')['data_objects_per_run'],80)
        self.assertEqual(geometry(p,'gfs_global')['data_objects_per_run'],30)
        # Exercise actual full-domain edge tiles for one genuine fixture frame.
        for model in p['models']:
            g=geometry(p,model); d=fixture(model,1,g['nx'],g['ny'])
            d['grid'].update(west=82,north=30)
            m,objects=pack(d)
            self.assertEqual(len(objects),g['spatial_tiles']); verify(m,objects)

    def test_retention_keeps_two_valid_runs_per_model_and_never_public(self):
        store=OfflineRunStore(); store.objects['public/sentinel']=b'unchanged'
        histories={}
        for model in ('ecmwf_ifs','gfs_global'):
            histories[model]=[]
            for n in range(3):
                m,objects=pack(fixture(model,run=n*21600)); store.publish(m,objects,store.revision)
                histories[model].append(f"{NAMESPACE}{model}/{m['run']}/")
        for model, prefixes in histories.items():
            self.assertFalse(any(k.startswith(prefixes[0]) for k in store.objects))
            self.assertEqual(store.catalog[model],{'current':prefixes[2],'previous':prefixes[1]})
            for prefix in prefixes[1:]: self.assertTrue(any(k.startswith(prefix) for k in store.objects))
        self.assertEqual(store.objects['public/sentinel'],b'unchanged')

    def test_readback_corruption_and_concurrent_promotion_do_not_prune_good_runs(self):
        store=OfflineRunStore()
        for n in range(2):
            m,objects=pack(fixture(run=n*21600)); store.publish(m,objects,store.revision)
        old=copy.deepcopy(store.catalog); revision=store.revision
        m,objects=pack(fixture()); key=m['chunks'][0]['key']
        with self.assertRaises(ValueError):
            store.publish(m,objects,revision,lambda s:s.objects.update({key:b'broken'}))
        self.assertEqual(store.catalog,old)
        m,objects=pack(fixture()); winner,winning_objects=pack(fixture('gfs_global'))
        with self.assertRaisesRegex(ValueError,'Concurrent'):
            store.publish(m,objects,revision,lambda s:s.publish(winner,winning_objects,s.revision))
        self.assertEqual(store.catalog['ecmwf_ifs'],old['ecmwf_ifs'])
        self.assertIn('gfs_global',store.catalog)
        # A failed staging attempt may leave an orphan; never delete it via a
        # blind prefix sweep that could race with another valid publication.
        self.assertTrue(any(k.startswith(old['ecmwf_ifs']['previous']) for k in store.objects))

    def test_older_model_run_cannot_replace_current_or_trigger_deletion(self):
        store=OfflineRunStore();m,objects=pack(fixture(run=21600));store.publish(m,objects,0)
        catalog=copy.deepcopy(store.catalog)
        m,objects=pack(fixture(run=0))
        with self.assertRaisesRegex(ValueError,'Stale'):store.publish(m,objects,store.revision)
        self.assertEqual(store.catalog,catalog)


if __name__=='__main__': unittest.main()
