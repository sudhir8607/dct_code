# ENGAGE end-to-end test – phase03 lists master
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


import base64
profiles={r['name']:r['id'] for r in call('GET','/user_profiles?limit=100',A)[1]['data']}
users={r['user_id']:r for r in call('GET','/users?limit=200',A)[1]['data']}
if 'test.rsh' not in users:
    rid=call('POST','/users',A,{'user_id':'test.rsh','first_name':'Test','last_name':'ZonalHead','is_active':1})[1]['id']
    call('PATCH',f'/users/{rid}',A,{'profile_id':profiles['Zonal Head / RSH'],'profile_name':'Zonal Head / RSH','zone_id':5})
    call('POST',f'/access/users/{rid}/reset-password',A,{'password':env['TEST_RSH_PASSWORD']})
    T=call('POST','/auth/login',body={'userId':'test.rsh','password':env['TEST_RSH_PASSWORD']})[1]['token']
    # sets a fresh own password so the forced change does not block; kept in .env
    import secrets,re
    new='Z'+secrets.token_hex(5)+'5'; call('POST','/auth/change-password',T,{'currentPassword':env['TEST_RSH_PASSWORD'],'newPassword':new})
    txt=open('.env').read(); open('.env','w').write(re.sub(r'^TEST_RSH_PASSWORD=.*$','TEST_RSH_PASSWORD='+new,txt,flags=re.M)); env['TEST_RSH_PASSWORD']=new
def perm(name,objs,nav):
    cur=call('GET',f"/access/profiles/{profiles[name]}/permissions",A)[1]
    o={x['object_name']:x for x in cur.get('objects',[])}
    for x in objs: o[x['object_name']]=x
    n=set(x['module_name'] for x in cur.get('navigation',[]) if x.get('is_accessible'))|set(nav)
    return call('PUT',f"/access/profiles/{profiles[name]}/permissions",A,{'objects':list(o.values()),'navigation':[{'module_name':m,'is_accessible':1} for m in n]})[0]
print('perms',perm('Engineer',[{'object_name':'service_appointments','can_view':1}],['field_service']),
      perm('Service Centre Head (SCH)',[{'object_name':'service_appointments','can_view':1,'can_edit':1}],['field_service','service_appointments']),
      perm('Zonal Head / RSH',[{'object_name':'service_appointments','can_view':1}],['field_service']))
call('PATCH','/service_resources/2',A,{'circle_id':11,'is_active':1})
