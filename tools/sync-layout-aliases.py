"""Keep existing imported layout URLs in sync with canonical cloud templates."""
import argparse
import json
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('--write',action='store_true',help='Update alias JSON; without this flag only check')
args=parser.parse_args()
manifest=json.loads((ROOT/'docs/layout-aliases.json').read_text(encoding='utf-8'))
def read(path):
    resolved=(ROOT/path).resolve()
    if not resolved.is_relative_to((ROOT/'layouts').resolve()):raise ValueError('Alias must stay within layouts/')
    return json.loads(resolved.read_text(encoding='utf-8'))
def normalized(t):return {k:v for k,v in t.items()if k!='name'}
errors=[]
for alias,targets in manifest['aliases'].items():
    old=read(alias)
    if isinstance(targets,str):
        source=read(targets);templates=source['templates'];required=source.get('requires',[])
    else:
        templates={kind:read(path)['templates'][kind]for kind,path in targets.items()}
        required=sorted({f for path in targets.values()for f in read(path).get('requires',[])})
    same={k:normalized(v)for k,v in old['templates'].items()}=={k:normalized(v)for k,v in templates.items()}
    same=same and set(old.get('requires',[]))==set(required)
    if same:continue
    if not args.write:errors.append(alias);continue
    # Keep the old visible label and template labels; all actual rendering data follows canonical JSON.
    old['templates']={k:dict(v,name=old['templates'].get(k,{}).get('name',v.get('name',k)))for k,v in templates.items()}
    if required:old['requires']=required
    else:old.pop('requires',None)
    (ROOT/alias).write_text(json.dumps(old,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    print('Updated',alias)
if errors:raise SystemExit('Cloud aliases are stale; run python tools/sync-layout-aliases.py --write:\n'+'\n'.join(errors))
print('Cloud aliases synchronized:',len(manifest['aliases']))
