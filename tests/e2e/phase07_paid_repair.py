# ENGAGE end-to-end test – phase07 paid repair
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
U={k:login('test.'+k,env['TEST_'+k.upper()+'_PASSWORD']) for k in ['hod','finance','commercial','store','cchead','vendor','rsh','sch','cc']}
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

print('perms',perm('Service Centre Head (SCH)',[{'object_name':'quotes','can_view':1,'can_edit':1}],['paid_repair']),
 perm('Commercial',[{'object_name':'paid_repair_po','can_view':1,'can_edit':1},{'object_name':'quotes','can_view':1,'can_view_all':1}],['paid_repair']),
 perm('Call Centre',[{'object_name':'quotes','can_view':1,'can_create':1,'can_edit':1,'can_view_all':1}],['paid_repair']),
 perm('Main Store (Inventory)',[{'object_name':'quotes','can_view':1,'can_view_all':1}],['paid_repair']))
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


from datetime import date, timedelta
CC=U['cc']
# a second out-of-warranty asset for flow B (made by admin; RJIL account so CC flow works)
acct=hno['account_id'] if 'account_id' in hno else None
sb=sql("select serial_no from assets where serial_no='TST-PR-B'")
if not sb:
    cols=[c for c in sql("select group_concat(column_name) from information_schema.columns where table_schema=database() and table_name='assets' and column_name not in ('id','serial_no','created_at','updated_at')").split(',')]
    sql(f"insert into assets (serial_no,{','.join(cols)}) select 'TST-PR-B',{','.join(cols)} from assets where id={hno['id']}")
bid=int(sql("select id from assets where serial_no='TST-PR-B'"))
import random
snA='TST-PR-A-'+str(random.randint(10000,99999))
sql(f"insert into assets (serial_no,{','.join(cols)}) select '{snA}',{','.join(cols)} from assets where id={hno['id']}") if 'cols' in dir() else None
if not sql(f"select id from assets where serial_no='{snA}'"):
    cols=[c for c in sql("select group_concat(column_name) from information_schema.columns where table_schema=database() and table_name='assets' and column_name not in ('id','serial_no','created_at','updated_at')").split(',')]
    sql(f"insert into assets (serial_no,{','.join(cols)}) select '{snA}',{','.join(cols)} from assets where id={hno['id']}")
aid=int(sql(f"select id from assets where serial_no='{snA}'"))
sql(f"update assets set serial_no=concat('TST-PR-B-old-',id) where serial_no='TST-PR-B'")
sql(f"insert into assets (serial_no,{','.join(cols)}) select 'TST-PR-B',{','.join(cols)} from assets where id={hno['id']}")
bid=int(sql("select id from assets where serial_no='TST-PR-B'"))
def register(asset_id):
    r=call('POST','/call-centre/calls',CC,{**base,'call_type':'FAULT','outcome':'REGISTER','asset_id':asset_id})
    return r
rA=register(aid); rB=register(bid)
chk('A out of warranty → Paid Repair, Pending Quotation',rA[0]==200 and rA[1]['case']['case_type']=='Paid Repair' and rA[1]['case']['stage']=='Pending Quotation',rA)
chk('B Paid Repair',rB[0]==200 and rB[1]['case']['case_type']=='Paid Repair',rB)
cA=rA[1]['case']['id']; cB=rB[1]['case']['id']
w=call('GET','/paid-repair/waiting',CC)[1]; chk('A in waiting-for-quote list',any(c['id']==cA for c in w))
chk('engineer cannot see paid repair list',call('GET','/paid-repair/waiting',EN)[0]==403)
chk('quote with no lines refused',call('POST',f'/paid-repair/cases/{cA}/quote',CC,{'lines':[]})[0]==400)
chk('unknown part refused',call('POST',f'/paid-repair/cases/{cA}/quote',CC,{'lines':[{'line_type':'PART','part_code':'NOPE','quantity':1}]})[0]==400)
chk('service line needs description',call('POST',f'/paid-repair/cases/{cA}/quote',CC,{'lines':[{'line_type':'SERVICE','quantity':1,'unit_price':100}]})[0]==400)
pp=call('GET',f'/paid-repair/price?part_code={part}',CC)[1]; chk('price from price book',float(pp['unit_price'])>0 and float(pp['tax_percent'])==18,pp)
lines=[{'line_type':'PART','part_code':part,'quantity':1},{'line_type':'SERVICE','description':'Site labour','quantity':1,'unit_price':2000,'tax_percent':18}]
r=call('POST',f'/paid-repair/cases/{cA}/quote',CC,{'lines':lines,'remarks':'test quote'})
exp=round(float(pp['unit_price'])*1.18+2360,2)
chk('quote saved with totals',r[0]==200 and abs(r[1]['total']-exp)<0.01,(r,exp))
qA=r[1]['id']
q=call('GET',f'/paid-repair/quotes/{qA}',CC)[1]; chk('quote Draft with 2 lines + opportunity',q['status']=='Draft' and len(q['lines'])==2 and q['opportunity_stage']=='Proposal/Price Quote',(q['status'],q.get('opportunity_stage')))
chk('send before approval refused',call('POST',f'/paid-repair/quotes/{qA}/send',CC,{'email':'a@b.com'})[0]==400)
r=call('POST',f'/paid-repair/quotes/{qA}/submit',CC,{}); chk('submitted → with Store',r[0]==200 and call('GET',f'/paid-repair/quotes/{qA}',CC)[1]['status']=='Submitted For Approval',r)
chk('cannot change while in approval',call('POST',f'/paid-repair/cases/{cA}/quote',CC,{'quote_id':qA,'lines':lines})[0]==400)
inst=call('GET',f'/paid-repair/quotes/{qA}',CC)[1]['request']['id']
chk('Commercial cannot approve first',call('POST',f'/approvals/requests/{inst}/act',U['commercial'],{'action':'APPROVE'})[0]==403)
call('POST',f'/approvals/requests/{inst}/act',U['store'],{'action':'REJECT','remarks':'use refurbished module'})
chk('Store rejects → Rejected by Store',call('GET',f'/paid-repair/quotes/{qA}',CC)[1]['status']=='Rejected by Store')
lines[0]['quantity']=2
r=call('POST',f'/paid-repair/cases/{cA}/quote',CC,{'quote_id':qA,'lines':lines}); chk('CC changes rejected quote',r[0]==200,r)
r=call('POST',f'/paid-repair/quotes/{qA}/submit',CC,{'remarks':'qty fixed'}); chk('resubmitted (round 2)',r[0]==200 and r[1].get('round')==2,r)
inst=call('GET',f'/paid-repair/quotes/{qA}',CC)[1]['request']['id']
call('POST',f'/approvals/requests/{inst}/act',U['store'],{'action':'APPROVE'})
chk('Store approves → Approved by Store',call('GET',f'/paid-repair/quotes/{qA}',CC)[1]['status']=='Approved by Store')
call('POST',f'/approvals/requests/{inst}/act',U['commercial'],{'action':'APPROVE'})
chk('Commercial approves → Approved by Commercial',call('GET',f'/paid-repair/quotes/{qA}',CC)[1]['status']=='Approved by Commercial')
chk('bad e-mail refused',call('POST',f'/paid-repair/quotes/{qA}/send',CC,{'email':'nope'})[0]==400)
r=call('POST',f'/paid-repair/quotes/{qA}/send',CC,{'email':'customer@example.com'}); q=call('GET',f'/paid-repair/quotes/{qA}',CC)[1]
chk('sent → Quote Sent, case stage Quote Sent',r[0]==200 and q['status']=='Quote Sent' and q['case_stage']=='Quote Sent',(r,q['status'],q['case_stage']))
chk('e-mail queued in outbox',sql(f"select count(*) from message_outbox where object_type='quotes' and object_id={qA} and to_address='customer@example.com'")=='1')
_r=urllib.request.urlopen(urllib.request.Request(B+f'/paid-repair/quotes/{qA}/document',headers={'authorization':'Bearer '+CC})).read().decode()
chk('quote document has lines and total',q['quote_number'] in _r and part in _r and 'Total' in _r)
chk('CC cannot enter PO',call('POST',f'/paid-repair/quotes/{qA}/po',CC,{'po_number':'PO1','po_date':str(date.today())})[0]==403)
chk('future PO date refused',call('POST',f'/paid-repair/quotes/{qA}/po',U['commercial'],{'po_number':'PO-T-'+str(qA),'po_date':str(date.today()+timedelta(days=3))})[0]==400)
r=call('POST',f'/paid-repair/quotes/{qA}/po',U['commercial'],{'po_number':'PO-T-'+str(qA),'po_date':str(date.today()),'po_amount':exp})
q=call('GET',f'/paid-repair/quotes/{qA}',CC)[1]
chk('PO → Closed Won, Work Order Received, visit created',r[0]==200 and q['opportunity_stage']=='Closed Won' and q['status']=='Work Order Received' and r[1]['visit']['appointment_number'],(r,q['opportunity_stage'],q['status']))
chk('case Assigned to Engineer',case(cA)['stage']=='Assigned to Engineer',case(cA)['stage'])

# B: approve quickly, send, reminder at 45/60 days, then lost
r=call('POST',f'/paid-repair/cases/{cB}/quote',CC,{'lines':[{'line_type':'SERVICE','description':'Inspection','quantity':1,'unit_price':1500}]}); qB=r[1]['id']
call('POST',f'/paid-repair/quotes/{qB}/submit',CC,{})
inst=call('GET',f'/paid-repair/quotes/{qB}',CC)[1]['request']['id']
call('POST',f'/approvals/requests/{inst}/act',U['store'],{'action':'APPROVE'})
r=call('POST',f'/approvals/requests/{inst}/act',U['commercial'],{'action':'REJECT','remarks':'price too low'})
chk('Commercial rejects → Rejected by Commercial',call('GET',f'/paid-repair/quotes/{qB}',CC)[1]['status']=='Rejected by Commercial')
call('POST',f'/paid-repair/cases/{cB}/quote',CC,{'quote_id':qB,'lines':[{'line_type':'SERVICE','description':'Inspection','quantity':1,'unit_price':2500}]})
call('POST',f'/paid-repair/quotes/{qB}/submit',CC,{})
inst=call('GET',f'/paid-repair/quotes/{qB}',CC)[1]['request']['id']
call('POST',f'/approvals/requests/{inst}/act',U['store'],{'action':'APPROVE'}); call('POST',f'/approvals/requests/{inst}/act',U['commercial'],{'action':'APPROVE'})
call('POST',f'/paid-repair/quotes/{qB}/send',CC,{'email':'customer@example.com'})
po=call('GET','/paid-repair/quotes?status=Quote%20Sent',U['commercial'])[1]; chk('B in waiting-for-PO list',any(x['id']==qB for x in po))
sql(f"update quotes set sent_at=now()-interval 46 day where id={qB}")
r=call('POST','/paid-repair/reminders/run',A,{}); chk('45-day reminder sent',r[1]['sent']>=1,r)
chk('45-day reminder not repeated',call('POST','/paid-repair/reminders/run',A,{})[1]['sent']==0)
sql(f"update quotes set sent_at=now()-interval 61 day where id={qB}")
chk('60-day final reminder sent',call('POST','/paid-repair/reminders/run',A,{})[1]['sent']>=1)
chk('lost needs reason',call('POST',f'/paid-repair/quotes/{qB}/lost',U['commercial'],{})[0]==400)
r=call('POST',f'/paid-repair/quotes/{qB}/lost',U['commercial'],{'reason':'PRICE','remarks':'customer chose local repair'})
q=call('GET',f'/paid-repair/quotes/{qB}',CC)[1]; k=case(cB)
chk('B Closed Lost, quote Work Order Not Received, case Rejected',r[0]==200 and q['opportunity_stage']=='Closed Lost' and q['status']=='Work Order Not Received' and (k['status'],k['stage'])==('Rejected','Rejected'),(q['opportunity_stage'],q['status'],k['status'],k['stage']))
chk('PO after lost refused',call('POST',f'/paid-repair/quotes/{qB}/po',U['commercial'],{'po_number':'X','po_date':str(date.today())})[0]==400)

# 7.9 visit → To be Invoiced ; 7.10 repeat within 3 months → Job Warranty
vA=[x for x in call('GET','/field/my-jobs',EN)[1] if x['case_id']==cA][0]['id']
r=complete(vA,False); k=case(cA)
chk('A visit done → Closed / To be Invoiced',r[0]==200 and (k['status'],k['stage'])==('Closed','To be Invoiced'),(r,k['status'],k['stage']))
lk=call('GET','/call-centre/lookup?q='+snA,CC)[1]
chk('lookup shows repeat within 3 months',any(x.get('repeat_of') and x['repeat_of']['id']==cA for x in lk['assets']),[x.get('repeat_of') for x in lk['assets']])
r=register(aid)
chk('repeat fault → Job Warranty, not charged',r[0]==200 and r[1]['case']['case_type']=='Job Warranty',r)
cR=r[1]['case']['id']
chk('repeat linked to paid repair case',sql(f"select parent_case_id from cases where id={cR}")==str(cA))
print('RESULT',ok)
print('cases',cA,cB,cR,'quotes',qA,qB)
