# ENGAGE end-to-end test – phase04 visit extras
# Runs against the local server (http://localhost:4000) and the database in backend/.env. It CREATES TEST DATA.
import os
BACKEND = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'backend')
import json, urllib.request, os, re
env = dict(l.strip().split('=',1) for l in open(os.path.join(BACKEND, '.env')) if '=' in l and not l.startswith('#'))
B='http://localhost:4000/api'
def call(m, path, tok=None, body=None):
    req=urllib.request.Request(B+path, method=m, data=json.dumps(body).encode() if body is not None else None, headers={'content-type':'application/json', **({'authorization':'Bearer '+tok} if tok else {})})
    try:
        with urllib.request.urlopen(req) as r: return r.status, json.loads(r.read() or b'null')
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or b'null')
def login(u,p): return call('POST','/auth/login',body={'userId':u,'password':p})[1].get('token')
A=login('admin',env['ADMIN_LOGIN_PASSWORD'])


import secrets,re
profiles={r['name']:r['id'] for r in call('GET','/user_profiles?limit=100',A)[1]['data']}
users={r['user_id']:r for r in call('GET','/users?limit=300',A)[1]['data']}
NEW=[('test.hod','HOD','HOD'),('test.finance','Finance','Finance'),('test.commercial','Commercial','Commercial'),('test.store','Store','Main Store (Inventory)'),('test.cchead','CCHead','Call Centre Head'),('test.vendor','Vendor','Vendor')]
txt=open(os.path.join(BACKEND, '.env')).read()
for uid,last,prof in NEW:
    key='TEST_'+uid.split('.')[1].upper()+'_PASSWORD'
    if uid in users and key in env: continue
    if uid not in users:
        rid=call('POST','/users',A,{'user_id':uid,'first_name':'Test','last_name':last,'is_active':1})[1]['id']
    else: rid=users[uid]['id']
    call('PATCH',f'/users/{rid}',A,{'profile_id':profiles[prof],'profile_name':prof,'zone_id':5,'circle_id':11})
    tmp='T'+secrets.token_hex(5)+'1'; call('POST',f'/access/users/{rid}/reset-password',A,{'password':tmp})
    T=call('POST','/auth/login',body={'userId':uid,'password':tmp})[1]['token']
    new='P'+secrets.token_hex(5)+'2'; call('POST','/auth/change-password',T,{'currentPassword':tmp,'newPassword':new})
    txt+=f'{key}={new}\n'; print('created',uid)
open(os.path.join(BACKEND, '.env'),'w').write(txt)
# test.cc and test.engineer, test.sch belong to zone 5 / circle 11
for uid in ['test.cc','test.engineer','test.sch']:
    call('PATCH',f"/users/{users[uid]['id']}",A,{'zone_id':5,'circle_id':11})
def perm(name,objs,nav=()):
    cur=call('GET',f"/access/profiles/{profiles[name]}/permissions",A)[1]
    o={x['object_name']:x for x in cur.get('objects',[])}
    for x in objs: o[x['object_name']]=x
    n=set(x['module_name'] for x in cur.get('navigation',[]) if x.get('is_accessible'))|set(nav)
    return call('PUT',f"/access/profiles/{profiles[name]}/permissions",A,{'objects':list(o.values()),'navigation':[{'module_name':m,'is_accessible':1} for m in n]})[0]
print(perm('Engineer',[{'object_name':'expense_management','can_view':1,'can_create':1}],['expense_management']),
      perm('Service Centre Head (SCH)',[{'object_name':'expense_management','can_view':1,'can_create':1}],['expense_management']),
      perm('Zonal Head / RSH',[{'object_name':'expense_management','can_view':1,'can_create':1}],['expense_management']),
      perm('Call Centre',[{'object_name':'expense_management','can_view':1,'can_create':1},{'object_name':'quotes','can_view':1,'can_create':1}],['expense_management','quotes']),
      perm('Vendor',[{'object_name':'invoice','can_view':1,'can_create':1}],['invoice']))
