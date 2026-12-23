# ENGAGE end-to-end test – phase08 pm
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



from datetime import date, timedelta
today=date.today(); CM_=U['commercial']
acc=int(sql(f"select account_id from assets where id={hno['id']}"))
if not sql("select id from sites where site_id='TST-PM-01'"):
    cols=[c for c in sql("select group_concat(column_name) from information_schema.columns where table_schema=database() and table_name='sites' and column_name not in ('id','site_id','account_id','created_at','updated_at','is_active')").split(',')]
    sql(f"insert into sites (site_id,account_id,is_active,{','.join(cols)}) select 'TST-PM-01',{acc},1,{','.join(cols)} from sites where id={hno['site_id']}")
SITE=int(sql("select id from sites where site_id='TST-PM-01'"))
o=call('GET',f'/pm/options?account_id={acc}',CM_); chk('form options: customers and sites',o[0]==200 and any(s['id']==SITE for s in o[1]['sites']),o)
chk('engineer cannot see PM contracts',call('GET','/pm/contracts',EN)[0]==403)
start=str(today-timedelta(days=10)); end=str(date(today.year+1,today.month,today.day)-timedelta(days=11))
po='PO-PM-T-'+str(int(sql('select count(*) from pm_contracts'))+1)
bad=dict(account_id=acc,po_number=po,po_date=str(today),start_date=start,end_date=end,pm_per_year=2,bills_per_year=4,contract_value=100000,site_ids=[])
chk('no site refused',call('POST','/pm/contracts',CM_,bad)[0]==400)
chk('end before start refused',call('POST','/pm/contracts',CM_,{**bad,'site_ids':[SITE],'end_date':start})[0]==400)
chk('5 PMs a year refused',call('POST','/pm/contracts',CM_,{**bad,'site_ids':[SITE],'pm_per_year':5})[0]==400)
chk('future PO date refused',call('POST','/pm/contracts',CM_,{**bad,'site_ids':[SITE],'po_date':str(today+timedelta(days=2))})[0]==400)
chk('CC cannot create contract',call('POST','/pm/contracts',CC,{**bad,'site_ids':[SITE]})[0]==403)
r=call('POST','/pm/contracts',CM_,{**bad,'site_ids':[SITE]}); chk('contract saved as Draft',r[0]==200,r); cid=r[1]['id']
chk('same PO again refused',call('POST','/pm/contracts',CM_,{**bad,'site_ids':[SITE]})[0]==400)
r=call('POST',f'/pm/contracts/{cid}/activate',CM_,{}); chk('activate: 2 PMs and 4 bills of 25000',r[0]==200 and r[1]['visits']==2 and r[1]['bills']==4 and r[1]['bill_amount']==25000,r)
chk('activate twice refused',call('POST',f'/pm/contracts/{cid}/activate',CM_,{})[0]==400)
c=call('GET',f'/pm/contracts/{cid}',CC)[1]
chk('schedule: PM1 at start, PM2 six months later',[p['due_date'] for p in c['schedule']][0]==start and len(c['schedule'])==2,c['schedule'])
chk('bills total = contract value',abs(sum(float(b['amount']) for b in c['bills'])-100000)<0.01 and c['bills'][0]['period_from']==start,c['bills'])
chk('cannot change an active contract',call('PUT',f'/pm/contracts/{cid}',CM_,{**bad,'site_ids':[SITE]})[0]==400)
due=call('GET','/pm/due?days=30',CC)[1]; p1=[p for p in due if p['contract_number']==c['contract_number']]
chk('PM1 in PM due list (10 days late)',len(p1)==1 and p1[0]['days_left']==-10,p1)
chk('SCH cannot open PM case',call('POST',f"/pm/schedule/{p1[0]['id']}/open-case",U['sch'],{})[0]==403)
r=call('POST',f"/pm/schedule/{p1[0]['id']}/open-case",CC,{}); chk('CC opens PM case',r[0]==200 and r[1]['case']['case_type']=='Preventive Maintenance',r)
pmc=r[1]['case']['id']
chk('PM case carries customer PO',sql(f'select customer_po_number from cases where id={pmc}')==po)
chk('open same PM twice refused',call('POST',f"/pm/schedule/{p1[0]['id']}/open-case",CC,{})[0]==400)
vid=r[1]['case']['visit']['id']
chk('fault-found needs text',call('POST',f'/pm/visits/{vid}/fault-found',EN,{})[0]==400)
r=call('POST',f'/pm/visits/{vid}/fault-found',EN,{'subject':'Rectifier module failed during PM'})
chk('fault during PM → linked case, same engineer',r[0]==200 and r[1]['case']['case_type']=='Fault During PM' and sql(f"select parent_case_id from cases where id={r[1]['case']['id']}")==str(pmc),r)
fdp=r[1]['case']; fv=fdp['visit']['id']
chk('fault case visit given to the PM engineer',visit(fv)['engineer_user_id']==visit(vid)['engineer_user_id'])
chk('fault-found on a non-PM visit refused',call('POST',f'/pm/visits/{fv}/fault-found',EN,{'subject':'x'})[0]==400)
r=complete(vid,False); k=case(pmc)
chk('PM visit done → Closed / To be Invoiced',r[0]==200 and (k['status'],k['stage'])==('Closed','To be Invoiced'),(r,k['status'],k['stage']))
chk('schedule row Done',sql(f"select status from pm_schedule where id={p1[0]['id']}")=='Done')
r=complete(fv,True); k=case(fdp['id'])
chk('fault during PM closes Resolved (not invoiced)',r[0]==200 and (k['status'],k['stage'])==('Closed','Resolved'),(k['status'],k['stage']))
b1=c['bills'][0]['id']
sql(f"update pm_bills set due_date=curdate()-interval 1 day where id={b1}")
r=call('POST','/pm/reminders/run',A,{}); chk('bill reminder: bill 1 now Due',r[1]['bills']>=1 and sql(f'select status from pm_bills where id={b1}')=='Due',r)
chk('engineer cannot invoice',call('POST',f'/pm/bills/{b1}/invoice',EN,{'invoice_number':'X','invoice_date':str(today)})[0]==403)
chk('future invoice date refused',call('POST',f'/pm/bills/{b1}/invoice',CM_,{'invoice_number':'PMINV-T-'+str(b1),'invoice_date':str(today+timedelta(days=1))})[0]==400)
r=call('POST',f'/pm/bills/{b1}/invoice',CM_,{'invoice_number':'PMINV-T-'+str(b1),'invoice_date':str(today)}); chk('bill invoiced',r[0]==200,r)
b2=c['bills'][1]['id']
chk('same invoice number refused',call('POST',f'/pm/bills/{b2}/invoice',CM_,{'invoice_number':'PMINV-T-'+str(b1),'invoice_date':str(today)})[0]==400)
bl=call('GET','/pm/bills?status=Invoiced',CM_)[1]; chk('billing list shows PMs done 1/1 for bill 1',any(x['id']==b1 and x['pm_done']==1 for x in bl),[x for x in bl if x['id']==b1])
r=call('POST',f'/pm/contracts/{cid}/cancel',CM_,{'reason':'test end'}); c=call('GET',f'/pm/contracts/{cid}',CM_)[1]
chk('cancel: PM2 and open bills cancelled, invoiced bill kept',c['status']=='Cancelled' and c['schedule'][1]['status']=='Cancelled' and c['bills'][0]['status']=='Invoiced' and c['bills'][3]['status']=='Cancelled',(c['status'],[x['status'] for x in c['schedule']],[x['status'] for x in c['bills']]))

# 8.3 – every case type can be created and closed
hp=call('GET','/call-centre/lookup?q=hp-01',CC)[1]['assets'][0]
expect={'FAULT':('Corrective Maintenance','Resolved'),'INSTALLATION':('Installation & Commissioning','To be Invoiced'),'AUDIT_AT':('Audit / Acceptance Testing (AT)','To be Invoiced'),
        'PM':('Preventive Maintenance','To be Invoiced'),'FAULT_DURING_PM':('Fault During PM','Resolved'),'JOB_WARRANTY':('Job Warranty','Resolved'),'SYSTEM_UPGRADE':('System Upgrade','Resolved')}
for t,(name,stage) in expect.items():
    r=call('POST','/call-centre/calls',CC,{**base,'call_type':t,'outcome':'REGISTER','asset_id':hp['id']})
    ok_=r[0]==200 and r[1]['case']['case_type']==name and r[1].get('visit')
    if not ok_: chk(f'{t} opened',False,r); continue
    cr=complete(r[1]['visit']['id'],False); k=case(r[1]['case']['id'])
    chk(f'{name}: opened and closed as {stage}',cr[0]==200 and (k['status'],k['stage'])==('Closed',stage),(cr,k['status'],k['stage']))
print('RESULT',ok)
print('contract',cid,'pm case',pmc,'fault case',fdp['id'])
