"""Explicit workstation-only PoC with durable local caps; never a cloud fallback.

No web server, password, uploader Secret or Public binding is involved. Hosted
workflows must use the server-gated poc command instead. This runner provides a
bounded way to validate GRIB before provisioning any cloud infrastructure.
"""
import argparse
import datetime as dt
import json
import os
from pathlib import Path
import time
import uuid

from .policy import CACHE, Disabled, load, private_output, require_enabled
from .poc import execute
from .sources import Fetcher

ONE_OFF_ECMWF_DATE='2026-11-29'  # Owner authorisation; never rolls forward automatically.


def bangkok_today():
    return (dt.datetime.now(dt.timezone.utc)+dt.timedelta(hours=7)).strftime('%Y-%m-%d')


class LocalBudget:
    def __init__(self, folder=CACHE/'local-budget'):
        self.folder=private_output(folder)
        self.folder.mkdir(parents=True,exist_ok=True)
        self.path=self.folder/'usage.json'
        self.lock=self.folder/'usage.lock'

    def reserve(self, model, config, one_off_ecmwf=False):
        if os.environ.get('GITHUB_ACTIONS') or os.environ.get('CF_PAGES'):
            raise Disabled('Local grants are forbidden in hosted jobs')
        require_enabled(config,model)
        try:
            fd=os.open(self.lock,os.O_CREAT|os.O_EXCL|os.O_WRONLY)
        except FileExistsError:
            raise Disabled('Another local PoC holds the budget lock; no download started') from None
        try:
            os.close(fd)
            state=json.loads(self.path.read_text()) if self.path.exists() else {'days':{},'reserved_bytes':0,'reservations':{}}
            day=dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%d')
            bangkok_day=bangkok_today()
            count=state['days'].get(day,0)
            if one_off_ecmwf:
                if bangkok_day!=ONE_OFF_ECMWF_DATE or model!='ecmwf_ifs' or config['limits']['runs_per_day']!=2 or count!=2 or state.get('one_off_ecmwf',{}).get(bangkok_day):
                    raise Disabled('One-off ECMWF grant requires exactly two used runs and can be used only once today')
            elif count>=config['limits']['runs_per_day']:
                raise Disabled('Local V2 daily budget exhausted')
            if state['reserved_bytes']+config['limits']['private_snapshot_bytes']>config['limits']['storage_bytes']:
                raise Disabled('Local V2 daily/storage budget exhausted')
            identity=str(uuid.uuid4())
            state['days'][day]=state['days'].get(day,0)+1
            state['reserved_bytes']+=config['limits']['private_snapshot_bytes']
            state['reservations'][identity]={'model_id':model,'expires':time.time()+600}
            if one_off_ecmwf:
                state.setdefault('one_off_ecmwf',{})[bangkok_day]={'reservation':identity,'used':True,'active':True,'max_bytes':12582912,'authorisation':'owner-confirmed single additional ECMWF PoC; no paid services'}
            part=self.path.with_suffix('.part');part.write_text(json.dumps(state));part.replace(self.path)
            return {'reservation':identity,'model_id':model,'scope':'lab-v2','ok':True}
        finally:
            self.lock.unlink(missing_ok=True)

    def check(self, grant, model, config_path):
        require_enabled(load(config_path),model)  # Reread local master/source kill switches.
        state=json.loads(self.path.read_text())
        entry=state['reservations'].get(grant['reservation'])
        if not entry or entry['model_id']!=model or entry['expires']<=time.time():
            raise Disabled('Local PoC reservation expired')

    def charge(self,grant,maximum,config):
        try:fd=os.open(self.lock,os.O_CREAT|os.O_EXCL|os.O_WRONLY)
        except FileExistsError:raise Disabled('Concurrent local budget charge') from None
        try:
            os.close(fd);state=json.loads(self.path.read_text());r=state['reservations'][grant['reservation']]
            if r.get('attempts',0)>=config['limits']['requests_per_run'] or r.get('transfer_reserved',0)+maximum>config['limits']['download_bytes_per_run']:
                raise Disabled('Local per-run request/transfer budget exhausted')
            r['attempts']=r.get('attempts',0)+1;r['transfer_reserved']=r.get('transfer_reserved',0)+maximum
            part=self.path.with_suffix('.part');part.write_text(json.dumps(state));part.replace(self.path)
        finally:self.lock.unlink(missing_ok=True)

    def finish(self,grant,success):
        fd=os.open(self.lock,os.O_CREAT|os.O_EXCL|os.O_WRONLY)
        try:
            os.close(fd);state=json.loads(self.path.read_text())
            for item in state.get('one_off_ecmwf',{}).values():
                if item['reservation']==grant['reservation']:
                    item.update(active=False,status='complete' if success else 'failed',restored_daily_limit=2)
            part=self.path.with_suffix('.part');part.write_text(json.dumps(state));part.replace(self.path)
        finally:self.lock.unlink(missing_ok=True)


def run(config_path,model,model_run,output=CACHE/'local-poc',reservation=None,one_off_ecmwf=False):
    config_path=private_output(config_path)
    config=load(config_path);require_enabled(config,model)
    # Check that the decoder loads before charging the durable resource budget.
    import eccodes
    budget=LocalBudget()
    if reservation and one_off_ecmwf:raise Disabled('Cannot create an exception while resuming a reservation')
    grant={'reservation':reservation} if reservation else budget.reserve(model,config,one_off_ecmwf)
    budget.check(grant,model,config_path)
    fetcher=Fetcher(config['limits'],before_request=lambda:budget.check(grant,model,config_path),charge=lambda maximum:budget.charge(grant,maximum,config))
    success=False
    try:
        summary=execute(config,model,model_run,output,grant=lambda *args:grant,fetcher=fetcher)
        success=True
    finally:budget.finish(grant,success)
    summary['execution']='workstation-private-poc'
    summary['eccodes_version']=eccodes.codes_get_api_version()
    return summary


def main():
    p=argparse.ArgumentParser()
    p.add_argument('--config',required=True)
    p.add_argument('--model',required=True,choices=['ecmwf_ifs','gfs_global'])
    p.add_argument('--run',required=True)
    p.add_argument('--reservation',help='Resume an unexpired reservation; attempts and bytes are never refunded')
    p.add_argument('--one-off-ecmwf-today',action='store_true',help='Owner-authorised third run for ECMWF only; defaults remain two/day')
    args=p.parse_args()
    try:print(json.dumps(run(args.config,args.model,args.run,reservation=args.reservation,one_off_ecmwf=args.one_off_ecmwf_today)))
    except Exception as error:
        print(json.dumps({'status':'deferred','error_type':type(error).__name__,'reason':str(error)[:180],'previous_dataset_retained':True}))
        raise SystemExit(1) from None


if __name__=='__main__':main()
