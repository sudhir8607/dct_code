# ENGAGE end-to-end test – phase13 messages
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
U={k:login('test.'+k,env['TEST_'+k.upper()+'_PASSWORD']) for k in ['hod','finance','commercial','store','cchead','vendor','rsh','sch','cc','nrc']}
EN=login('test.engineer',env['TEST_ENGINEER_PASSWORD'])
U['engineer']=EN
me={k:call('GET','/auth/me',t)[1]['id'] for k,t in U.items()}

profiles={r['name']:r['id'] for r in call('GET','/user_profiles?limit=100',A)[1]['data']}
def perm(name,objs,nav=()):
    cur=call('GET',f"/access/profiles/{profiles[name]}/permissions",A)[1]
    o={x['object_name']:x for x in cur.get('objects',[])}
    for x in objs: o[x['object_name']]=x
    n=set(x['module_name'] for x in cur.get('navigation',[]) if x.get('is_accessible'))|set(nav)
    return call('PUT',f"/access/profiles/{profiles[name]}/permissions",A,{'objects':list(o.values()),'navigation':[{'module_name':m,'is_accessible':1} for m in n]})[0]

print('perms',perm('Commercial',[{'object_name':'pm_contracts','can_view':1,'can_create':1,'can_edit':1,'can_view_all':1},{'object_name':'pm_billing','can_view':1,'can_edit':1}],['pm']),
 perm('Call Centre',[{'object_name':'pm_schedule','can_view':1,'can_edit':1},{'object_name':'pm_contracts','can_view':1,'can_view_all':1}],['pm']),
 perm('Service Centre Head (SCH)',[{'object_name':'pm_contracts','can_view':1}],['pm']))
for k in list(U): U[k]=login('test.'+k,env['TEST_'+k.upper()+'_PASSWORD'])
EN=U['engineer']; CC=U['cc']
ok=[0,0]
def chk(name,cond,extra=''):
    ok[0 if cond else 1]+=1; print(('PASS ' if cond else 'FAIL ')+name, extra if not cond else '')
import urllib.request, subprocess
def sql(q):
    return subprocess.run(['bash','-c',f'cd "{BACKEND}" && set -a && . ./.env && set +a && MYSQL_PWD="$MYSQL_PASSWORD" mysql --skip-ssl-verify-server-cert -h "$MYSQL_HOST" -u "$MYSQL_USER" "$MYSQL_DATABASE" -N -e "{q}" 2>/dev/null'],capture_output=True,text=True).stdout.strip()
def photo(v):
    req=urllib.request.Request(B+f'/field/visits/{v}/report-photo?filename=r.png',method='POST',data=b'\x89PNG\r\n\x1a\ntest',headers={'content-type':'image/png','authorization':'Bearer '+EN})
    with urllib.request.urlopen(req) as r: return json.loads(r.read())['id']
part='58758'
def new_visit(call_type='FAULT'):
    r=call('POST','/call-centre/calls',U['cc'],{**base,'call_type':call_type,'outcome':'REGISTER','asset_id':a['id']})
    cid=r[1]['case']['id']
    j=[x for x in call('GET','/field/my-jobs',EN)[1] if x['case_id']==cid]
    return cid, j[0]['id']
exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'stock_eng.py')).read()); stock_engineer(A, EN, part)
def complete(v, parts=True):
    return call('POST',f'/field/visits/{v}/complete',EN,{'work_done':'replaced module','customer_rep_name':'Site guard','report_attachment_id':photo(v),'parts':[{'part_code':part,'quantity':1,'fitted_serial_no':'FIT1','faulty_serial_no':'FLT1'}] if parts else []})
def visit(v,tok=None): return call('GET',f'/field/visits/{v}',tok or A)[1]
def case(c): return call('GET',f'/cases/{c}',A)[1]






import random, time
from datetime import date, timedelta
SCH=U['sch']; FIN=U['finance']; T=str(date.today()); tag=str(random.randint(10000,99999))
ids={k:me[k] for k in me}
sql(f"update users set email='eng{tag}@example.com', mobile='98000{tag}' where user_id='test.engineer'")
sql(f"update users set email='sch{tag}@example.com', mobile=NULL where user_id='test.sch'")
def last_note(uid, after): return sql(f"select concat(title,' | ',message) from notifications where recipient_user_id={uid} and id>{after} order by id desc limit 1")
def notes(uid, after): return sql(f"select group_concat(title separator ' || ') from notifications where recipient_user_id={uid} and id>{after}")
def out(uid, after): return sql(f"select group_concat(concat(channel,':',event_code,':',status,':',to_address) separator ' || ') from message_outbox where recipient_user_id={uid} and id>{after}")
n0=int(sql("select coalesce(max(id),0) from notifications")); o0=int(sql("select coalesce(max(id),0) from message_outbox"))
# new case → SCH: in-app + email (SMS off as per sheet); engineer: SA assigned in-app + SMS
r=call('POST','/call-centre/calls',CC,{**base,'call_type':'FAULT','outcome':'REGISTER','asset_id':a['id']}); cno=r[1]['case']['case_number']; sa=r[1]['visit']
chk('SCH in-app: New case',('New case '+cno) in (notes(ids['sch'],n0) or ''),notes(ids['sch'],n0))
o=out(ids['sch'],o0) or ''
chk('SCH email queued with case details, no SMS',f'EMAIL:CASE_CREATED:Queued:sch{tag}@example.com' in o and 'SMS:CASE_CREATED' not in o,o)
em=sql(f"select body from message_outbox where recipient_user_id={ids['sch']} and event_code='CASE_CREATED' and id>{o0} limit 1")
chk('email body filled (case, site, link)',cno in em and 'http' in em and '{{' not in em,em[:200])
chk('engineer in-app: SA assigned',('Service appointment '+sa['appointment_number']) in (notes(ids['engineer'],n0) or ''),notes(ids['engineer'],n0))
chk('engineer SMS queued to mobile',f'SMS:SA_ASSIGNED:Queued:98000{tag}' in (out(ids['engineer'],o0) or ''),out(ids['engineer'],o0))
# expense approval → SCH (no mobile) ; rejection → engineer in-app + SMS + email
n1=int(sql("select max(id) from notifications")); o1=int(sql("select max(id) from message_outbox"))
e=call('POST','/expenses',EN,{'purpose_code':'CASE','type_code':'OTHER_THAN_TOUR','document_date':T})[1]['id']
call('POST',f'/expenses/{e}/visits',EN,{'case_number':cno,'purpose':'visit'})
call('POST',f'/expenses/{e}/lines',EN,{'head_code':'OTHER','amount':120})
chk('expense submitted',call('POST',f'/expenses/{e}/submit',EN,{})[0]==200)
chk('SCH in-app: expense for approval',any(x and 'for approval' in x for x in [notes(ids['sch'],n1)]),notes(ids['sch'],n1))
chk('SCH SMS: no mobile number recorded',('SMS:EXPENSE_APPROVAL:No mobile number' in (out(ids['sch'],o1) or '')),out(ids['sch'],o1))
p=[x for x in call('GET','/approvals/mine',SCH)[1] if x['object_type']=='expenses' and x['object_id']==e][0]
call('POST',f"/approvals/requests/{p['id']}/act",SCH,{'action':'REJECT','remarks':'No bill'})
ln=last_note(ids['engineer'],n1) or ''
chk('engineer in-app: rejected by SCH with reason','rejected by Test SCH' in ln and 'No bill' in ln,ln)
o=out(ids['engineer'],o1) or ''
chk('engineer SMS + email for rejection','SMS:EXPENSE_REJECTED:Queued' in o and 'EMAIL:EXPENSE_REJECTED:Queued' in o,o)
# general (official) expense rejection: in-app only
n2=int(sql("select max(id) from notifications")); o2=int(sql("select max(id) from message_outbox"))
sql(f"update users set mobile='98111{tag}' where user_id='test.sch'")
g=call('POST','/expenses',SCH,{'purpose_code':'OFFICIAL','type_code':'COURIER','document_date':T})[1]['id']
call('POST',f'/expenses/{g}/lines',SCH,{'head_code':'COURIER','amount':90})
req=urllib.request.Request(B+f'/expenses/{g}/attachments',method='POST',data=b'%PDF-1.4 x',headers={'content-type':'application/pdf','authorization':'Bearer '+SCH}); urllib.request.urlopen(req)
call('POST',f'/expenses/{g}/submit',SCH,{})
p=[x for x in call('GET','/approvals/mine',U['rsh'])[1] if x['object_type']=='expenses' and x['object_id']==g][0]
call('POST',f"/approvals/requests/{p['id']}/act",U['rsh'],{'action':'REJECT','remarks':'Personal'})
chk('general expense rejection: in-app wording','General Expense request' in (sql(f"select message from notifications where recipient_user_id={ids['sch']} and id>{n2} order by id desc limit 1") or ''))
chk('general expense rejection: no SMS/email','GENERAL_EXPENSE_REJECTED' not in (out(ids['sch'],o2) or ''))
# draft complaint → engineer SMS (13.5)
o3=int(sql("select max(id) from message_outbox"))
call('POST','/call-centre/calls',CC,{**base,'call_type':'FAULT','outcome':'DRAFT','asset_id':a['id']})
chk('draft: SMS to engineer','SMS:DRAFT_CASE:Queued' in (out(ids['engineer'],o3) or ''),out(ids['engineer'],o3))
# bell
b=call('GET','/messages/notifications',EN)[1]
chk('bell shows unread count and items',b['unread']>0 and len(b['items'])>0 and b['items'][0].get('link'),b['unread'])
x=b['items'][0]['id']; call('POST','/messages/notifications/read',EN,{'id':x})
chk('mark one read',call('GET','/messages/notifications',EN)[1]['unread']==b['unread']-1)
call('POST','/messages/notifications/read',EN,{'id':'all'})
chk('mark all read',call('GET','/messages/notifications',EN)[1]['unread']==0)
chk('others cannot read my notifications (only own)',all(i['id']!=x for i in call('GET','/messages/notifications',SCH)[1]['items']))
# templates (13.1)
ts=call('GET','/messages/templates',A)[1]; t=[x for x in ts if x['event_code']=='SA_ASSIGNED' and x['channel']=='INAPP'][0]
chk('templates listed (≥ 30)',len(ts)>=30,len(ts))
chk('non-admin cannot list templates',call('GET','/messages/templates',SCH)[0]==403)
chk('empty text refused',call('PUT',f"/messages/templates/{t['id']}",A,{'subject':t['subject'],'body':'','is_active':1})[0]==400)
em_t=[x for x in ts if x['event_code']=='CASE_CREATED' and x['channel']=='EMAIL'][0]
chk('email without subject refused',call('PUT',f"/messages/templates/{em_t['id']}",A,{'subject':'','body':em_t['body'],'is_active':1})[0]==400)
chk('admin changes wording',call('PUT',f"/messages/templates/{t['id']}",A,{'subject':t['subject'],'body':'NEW JOB {{record}} for case {{case_number}} – call the site first','is_active':1})[0]==200)
n4=int(sql("select max(id) from notifications"))
r=call('POST','/call-centre/calls',CC,{**base,'call_type':'FAULT','outcome':'REGISTER','asset_id':a['id']})
chk('new wording used',('NEW JOB '+r[1]['visit']['appointment_number']) in (sql(f"select message from notifications where recipient_user_id={ids['engineer']} and id>{n4} order by id limit 1") or ''))
call('PUT',f"/messages/templates/{t['id']}",A,{'subject':t['subject'],'body':t['body'],'is_active':1})
# outbox (13.4)
ob=call('GET','/messages/outbox',A)[1]
chk('message log for admin',len(ob['rows'])>0 and 'provider' in ob)
f=call('POST','/messages/outbox/send',A)[1]
chk('no provider set → messages wait (Queued)',f['sent']==0 and not f['provider']['email'] and sql(f"select status from message_outbox where recipient_user_id={ids['engineer']} and channel='SMS' order by id desc limit 1")=='Queued',f)
print('RESULT',ok)
