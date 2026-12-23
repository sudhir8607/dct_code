# ENGAGE end-to-end test – phase03 case opening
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

o=call('GET','/call-centre/options',A)[1]
print('0 master call types:',[c['label'] for c in o['callTypes']][:3],'| SMR:',o['checklistChoices']['CHK_SMR_TYPE'])
CC=login('test.cc',env['TEST_CC_PASSWORD']); print('cc login', bool(CC))
# forced password change is a screen rule; API still works
look=call('GET','/call-centre/lookup?q=hp-01',CC)[1]; a=look['assets'][0]; print('1 lookup:',a['serial_no'],a['warranty_status'],'circle',a['circle_name'])
hno=call('GET','/call-centre/lookup?q=hno23',CC)[1]['assets'][0]; print('  hno23:',hno['warranty_status'])
ck={'product_serial_no':'hp-01','contact_name':'Ravi','contact_mobile':'9800000000','smr_type':'50A','system_type':'Outdoor','fault_observed':'Rectifier alarm, no output'}
base=dict(caller_name='Ravi',caller_mobile='9800000000',checklist=ck)
r=call('POST','/call-centre/calls',CC,{**base,'call_type':'FAULT','outcome':'ONLINE_SUPPORT','asset_id':a['id']}); print('2 online support:',r[0],r[1].get('message'))
r=call('POST','/call-centre/calls',CC,{**base,'call_type':'FAULT','outcome':'DRAFT','asset_id':a['id']}); print('3 draft:',r[0],r[1].get('message'),'engineer',r[1].get('draft',{}).get('engineer_user_id')); d1=r[1]['draft']['id']
r=call('POST','/call-centre/calls',CC,{**base,'call_type':'FAULT','outcome':'DRAFT','asset_id':a['id']}); d2=r[1]['draft']['id']
E=login('test.engineer',env['TEST_ENGINEER_PASSWORD'])
print('4 engineer drafts:',[x['pre_registration_number'] for x in call('GET','/call-centre/drafts',E)[1]][:3])
r=call('POST',f'/call-centre/drafts/{d1}/decision',E,{'decision':'ACCEPT','remarks':'Needs site visit'}); print('  accept:',r[0],r[1].get('case'))
r=call('POST',f'/call-centre/drafts/{d2}/decision',E,{'decision':'IGNORE','remarks':'Customer issue, no fault'}); print('5 ignore:',r[0],r[1])
r=call('POST',f'/call-centre/drafts/{d2}/decision',E,{'decision':'ACCEPT'}); print('  decide twice:',r[0],r[1].get('error'))
r=call('POST','/call-centre/calls',CC,{**base,'call_type':'FAULT','outcome':'REGISTER','asset_id':hno['id']}); print('6 out of warranty:',r[0],r[1].get('message'),r[1].get('case',{}).get('stage'))
r=call('POST','/call-centre/calls',CC,{**base,'call_type':'FAULT','outcome':'ONLINE_SUPPORT','asset_id':hno['id']}); print('7 online on paid:',r[0],r[1].get('error'))
r=call('POST','/call-centre/calls',CC,{**base,'call_type':'FAULT','outcome':'REGISTER','site_id':1,'reported_serial_no':'XYZ-NOSTICKER'}); print('8 exceptional:',r[0],r[1].get('message'),r[1].get('case',{}).get('stage')); ex=r[1]['case']['id']
S=login('test.sch',env['TEST_SCH_PASSWORD'])
print('  sch exceptional list:',[x['case_number'] for x in call('GET','/call-centre/exceptional',S)[1]][:3])
r=call('POST',f'/call-centre/cases/{ex}/confirm-asset',S,{'asset_id':a['id'],'remarks':'Verified with photo'}); print('  confirm:',r[0],r[1])
r=call('POST','/call-centre/calls',CC,{**base,'call_type':'PM','outcome':'REGISTER','asset_id':a['id']}); print('9 PM:',r[0],r[1].get('message'),r[1].get('case',{}).get('stage'))
r=call('POST','/call-centre/assets',CC,{'serial_no':'TST-NEW-1','part_code_id':1,'account_id':5,'circle_id':11,'purchase_date':'2026-01-01','warranty_from_dod_months':18,'warranty_from_install_months':12}); print('10 CC asset non-RJIL:',r[0],r[1].get('error'))
r=call('POST','/call-centre/calls',CC,{'call_type':'FAULT','outcome':'REGISTER','asset_id':a['id']}); print('   missing caller:',r[0],r[1].get('error'))
for who,t in [('cc',CC),('engineer',E),('sch',S),('admin',A)]:
    d=call('GET','/cases?limit=100',t)[1]; print(f'11 {who} sees',d['pagination']['total'],'cases')
print('12 history:',[(h['field_name'],h['new_value'],h['remarks']) for h in call('GET',f'/call-centre/cases/{ex}/history',S)[1]])
rv=[r for r in call('GET','/reference_values?q=CHK_SMR_TYPE&limit=50',A)[1]['data'] if r['value_code']=='200A'][0]
call('PATCH',f"/reference_values/{rv['id']}",A,{'is_active':0})
print('13 after making 200A inactive:',call('GET','/call-centre/options',A)[1]['checklistChoices']['CHK_SMR_TYPE'])
call('PATCH',f"/reference_values/{rv['id']}",A,{'is_active':1})
print('   restored:',call('GET','/call-centre/options',A)[1]['checklistChoices']['CHK_SMR_TYPE'][-1])
