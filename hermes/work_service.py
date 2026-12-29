"""Dedicated job consumer on the Hermes host. The Work key stays outside the model runtime."""
import concurrent.futures
import json
import os
from pathlib import Path
import subprocess
import time
import urllib.request
import urllib.error

SOURCE = Path(__file__).with_name("work_inference.py").read_text()
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args):
        return None

def door(action, data):
    url="https://www.hamptonestatesjersey.com/api/hermes/work/"+action
    req=urllib.request.Request(url, data=json.dumps(data).encode(), headers={
        "User-Agent":"Hampton-Staff-Work/1.0","Content-Type":"application/json",
        "Authorization":"Bearer "+Path(os.environ["WORK_KEY_FILE"]).read_text().strip()})
    with urllib.request.build_opener(NoRedirect).open(req,timeout=18) as resp:
        return json.load(resp)

def infer(task):
    call = subprocess.run(["/usr/bin/docker","exec","-i","hermes","python","-c",SOURCE],
        input=json.dumps(task).encode(), capture_output=True, timeout=175)
    if call.returncode:
        raise RuntimeError("inference")
    return json.loads(call.stdout.decode().strip().splitlines()[-1])

def finish(task):
    args={"id":task.pop("id"), "attempt":task.pop("attempt")}
    try:
        args["result"]=infer(task)
    except Exception as exc:
        print("Inference failed",type(exc).__name__,flush=True)
        args["result"]=None
    for delay in (0,3,7):
        try:
            time.sleep(delay)
            door("finish",args)
            return
        except urllib.error.HTTPError as exc:
            print("Delivery HTTP",exc.code,flush=True)
            if exc.code==409:
                return
        except Exception as exc:
            print("Delivery failed",type(exc).__name__,flush=True)

if __name__=="__main__":
    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as jobs:
        active=[]
        while True:
            active=[f for f in active if not f.done()]
            try:
                if len(active)<3:
                    task=door("next",{})["task"]
                    if task:
                        active.append(jobs.submit(finish,task))
                        continue
                time.sleep(5)
            except Exception as exc:
                print("Work unavailable",type(exc).__name__,getattr(exc,"code",""),flush=True)
                time.sleep(20)
