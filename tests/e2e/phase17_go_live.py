# ENGAGE end-to-end test – phase17 go live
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







import random, io, zipfile, openpyxl
tag=str(random.randint(10000,99999))
def xlsx(rows):
    wb=openpyxl.Workbook(); ws=wb.active
    for r in rows: ws.append(r)
    b=io.BytesIO(); wb.save(b); return b.getvalue()
def up(kind,data,save=False,tok=None,name='load.xlsx'):
    req=urllib.request.Request(B+f'/golive/{kind}?filename={name}'+('&mode=save' if save else ''),method='POST',data=data,headers={'content-type':'application/octet-stream','authorization':'Bearer '+(tok or A)})
    try:
        with urllib.request.urlopen(req) as r: return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or b'null')
# readiness
r=call('GET','/golive/check',A); chk('readiness for admin',r[0]==200 and len(r[1]['checks'])>=15,len(r[1].get('checks',[])))
items={c['item']:c for c in r[1]['checks']}
chk('test users flagged before go-live',items['Test users still active']['ok'] is False and items['Test users still active']['count']>0)
chk('SAP shown as not set',items['SAP link (SAP_API_URL)']['ok'] is False)
chk('engineer cannot open go-live',call('GET','/golive/check',EN)[0]==403)
for k in ['opening_stock','open_cases']:
    req=urllib.request.Request(B+f'/golive/{k}/template',headers={'authorization':'Bearer '+A}); d=urllib.request.urlopen(req).read()
    chk(f'{k} template is an xlsx',zipfile.is_zipfile(io.BytesIO(d)))
chk('unknown upload 404',up('nope',xlsx([['a']]))[0]==404)
chk('non-admin upload refused',up('opening_stock',xlsx([['place *'],['x']]),tok=U['store'])[0]==403)
# opening stock
MS=[p for p in call('GET','/inventory/places',A)[1] if p['type_code']=='MAIN_STORE'][0]
H=['place *','part_code *','qty *','condition','serial_numbers','received_date']
bad=xlsx([H,['No Such Place','TST-CNT-1',1,'','',''],[MS['name'],'NOPE-1',1,'','',''],[MS['name'],'TST-SER-1',2,'',f'O{tag}-1',''],
          [MS['name'],'TST-CNT-1',1,'Broken','',''],[MS['name'],'TST-CNT-1',1.5,'','',''],[MS['name'],'TST-CNT-1',1,'','','2099-01-01'],[MS['name'],'TST-CNT-1',2,'','X1','']])
r=up('opening_stock',bad)[1]
rows={e['row'] for e in r['errors']}
chk('every bad stock row reported by Excel row',rows=={2,3,4,5,6,7,8},r['errors'])
chk('save refused while problems exist',up('opening_stock',bad,True)[1]['saved']==0)
before=float(sql(f"select coalesce(sum(qty),0) from stock_lots l join products p on p.id=l.product_id where p.part_code='TST-CNT-1' and l.location_id={MS['id']} and l.stock_status='OK'"))
good=xlsx([H,[MS['name'],'TST-CNT-1',3,'OK','','2026-11-01'],[MS['name'],'TST-SER-1',2,'',f'O{tag}-1, O{tag}-2','']])
r=up('opening_stock',good)[1]; chk('good stock file checks clean',r['valid']==2 and not r['errors'],r)
r=up('opening_stock',good,True)[1]; chk('opening stock saved',r['saved']==2,r)
after=float(sql(f"select coalesce(sum(qty),0) from stock_lots l join products p on p.id=l.product_id where p.part_code='TST-CNT-1' and l.location_id={MS['id']} and l.stock_status='OK'"))
chk('counted part +3 at Main Store',after==before+3,(before,after))
chk('received date kept for oldest-first',sql(f"select date(max(received_at)) from stock_lots l join products p on p.id=l.product_id where p.part_code='TST-CNT-1' and l.location_id={MS['id']} and date(l.received_at)='2026-11-01'")=='2026-11-01')
chk('serials in stock at Main Store',sql(f"select count(*) from stock_serials where serial_no in ('O{tag}-1','O{tag}-2') and location_id={MS['id']}")=='2')
chk('movement recorded as Opening stock',int(sql(f"select count(*) from inventory_transactions where transaction_type='Opening stock' and serial_no='O{tag}-1'"))==1)
r=up('opening_stock',xlsx([H,[MS['name'],'TST-SER-1',1,'',f'O{tag}-1','']]))[1]
chk('same serial again refused',r['errors'] and 'already in stock' in r['errors'][0]['message'],r)
dupe=xlsx([H,[MS['name'],'TST-SER-1',1,'',f'P{tag}','',],[MS['name'],'TST-SER-1',1,'',f'P{tag}','']])
chk('serial twice in the file refused',any('twice' in e['message'] for e in up('opening_stock',dupe)[1]['errors']))
# open cases from SFDC
C=['old_case_number *','case_type *','stage','circle *','site_id','serial_no','account','reported_date','description *','caller_name','caller_mobile','engineer_user_id']
circle=sql(f"select circle_name from circles where id=(select circle_id from users where id={me['sch']})")
bad=xlsx([C,[f'SF{tag}-9','Made Up Type','',circle,'','','','','x','','',''],[f'SF{tag}-8','Corrective Maintenance','Resolved',circle,'','','','','x','','',''],
          [f'SF{tag}-7','Corrective Maintenance','','Atlantis','','','','','x','','',''],[f'SF{tag}-6','Corrective Maintenance','',circle,'','','','','','','',''],
          [f'SF{tag}-5','Corrective Maintenance','',circle,'','NO-SERIAL','','','x','','',''],[f'SF{tag}-4','Paid Repair','',circle,'','','','','x','','','nobody.here']])
r=up('open_cases',bad)[1]; chk('every bad case row reported',{e['row'] for e in r['errors']}=={2,3,4,5,6,7},r['errors'])
good=xlsx([C,[f'SF{tag}-1','Corrective Maintenance','Assigned to Engineer',circle,'','hp-01','','2026-12-01','Rectifier alarm since last week','Ravi','9800000000','test.engineer'],
           [f'SF{tag}-2','PAID_REPAIR','Pending Quotation',circle,'','','','','Out of warranty, customer wants quote','','','']])
r=up('open_cases',good,True)[1]; chk('2 open cases brought over',r['saved']==2,r)
k=sql(f"select concat(case_type,'|',stage,'|',status,'|',coalesce(sch_user_id,0),'|',coalesce(engineer_user_id,0),'|',legacy_source) from cases where legacy_case_number='SF{tag}-1'")
chk('CM case: type, stage, owner SCH, engineer, source',k==f"Corrective Maintenance|Assigned to Engineer|In-Process|{me['sch']}|{me['engineer']}|SFDC",k)
k2=sql(f"select concat(case_type,'|',stage,'|',status) from cases where legacy_case_number='SF{tag}-2'")
chk('Paid repair waits for a quote',k2=='Paid Repair|Pending Quotation|New',k2)
chk('history says brought over from SFDC',int(sql(f"select count(*) from case_history h join cases c on c.id=h.case_id where c.legacy_case_number='SF{tag}-1' and h.remarks like 'Brought over from SFDC%'"))==1)
chk('same old case again refused',any('already loaded' in e['message'] for e in up('open_cases',good)[1]['errors']))
# 17.5 live circles
cid=int(sql(f"select circle_id from users where id={me['sch']}")); other=int(sql(f"select id from circles where id<>{cid} limit 1"))
chk('non-admin cannot change live circles',call('PUT','/golive/live-circles',U['sch'],{'circle_ids':[cid]})[0]==403)
chk('unknown circle refused',call('PUT','/golive/live-circles',A,{'circle_ids':[999999]})[0]==400)
chk('only another circle live',call('PUT','/golive/live-circles',A,{'circle_ids':[other]})[0]==200)
r=call('POST','/call-centre/calls',CC,{**base,'call_type':'FAULT','outcome':'REGISTER','asset_id':a['id']})
chk('call for a circle not yet live refused',r[0]==400 and 'not live on ENGAGE yet' in r[1]['error'],r)
call('PUT','/golive/live-circles',A,{'circle_ids':[cid,other]})
chk('after adding the circle the call goes through',call('POST','/call-centre/calls',CC,{**base,'call_type':'FAULT','outcome':'REGISTER','asset_id':a['id']})[0]==200)
call('PUT','/golive/live-circles',A,{'circle_ids':[]})
chk('back to all circles live',call('GET','/golive/check',A)[1]['live']=='all')
print('RESULT',ok)
