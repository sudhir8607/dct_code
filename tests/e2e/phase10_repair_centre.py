# ENGAGE end-to-end test – phase10 repair centre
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





import random
from datetime import date, timedelta
STO=U['store']; SCH=U['sch']; NRC=U['nrc']; HOD=U['hod']; FIN=U['finance']
tag=str(random.randint(10000,99999))
for code,ser,price in [('TST-SMR-1',1,8000),('TST-COMP-1',0,50),('TST-COMP-2',0,70)]:
    if not sql(f"select id from products where part_code='{code}'"):
        sql(f"insert into products (part_code,type,price,product_description,is_active,is_serialized) values ('{code}','Spare',{price},'Test {code}',1,{ser})")
r=call('POST','/repair/bom',STO,{'part_code':'TST-SMR-1','component_part_code':'TST-COMP-1','board_position':'PFC','qty':2}); chk('BOM line saved',r[0]==200,r)
chk('BOM: product cannot be own component',call('POST','/repair/bom',STO,{'part_code':'TST-SMR-1','component_part_code':'TST-SMR-1','board_position':'PFC'})[0]==400)
def place(tok,typ): return [p for p in call('GET','/inventory/places',tok)[1] if p['type_code']==typ][0]
if not [p for p in call('GET','/inventory/places',A)[1] if p['type_code']=='NRC']:
    ms=[p for p in call('GET','/inventory/places',A)[1] if p['type_code']=='MAIN_STORE'][0]
    chk('NRC place set up',call('POST','/inventory/places',A,{'type_code':'NRC','name':'National Repair Centre','supplier_location_id':ms['id']})[0]==200)
ENP=place(EN,'ENGINEER'); SCHP=place(SCH,'SCH_STORE'); MS=place(STO,'MAIN_STORE'); NP=place(NRC,'NRC')
chk('NRC user works for the NRC',NP['name'].startswith('National Repair'),NP)
NEW=f'NEW{tag}'; FLT=f'FLT{tag}'
call('POST','/inventory/adjust',A,{'location_id':ENP['id'],'part_code':'TST-SMR-1','qty':1,'serials':NEW,'opening':True,'reason':'test'})
hp=call('GET','/call-centre/lookup?q=hp-01',CC)[1]['assets'][0]
r=call('POST','/call-centre/calls',CC,{**base,'call_type':'FAULT','outcome':'REGISTER','asset_id':hp['id'],'checklist':{**ck,'fault_observed':'SMR no output, smell of burning'}})
v=r[1]['visit']['id']; caseno=r[1]['case']['case_number']
r=call('POST',f'/field/visits/{v}/complete',EN,{'work_done':'replaced SMR','customer_rep_name':'Guard','report_attachment_id':photo(v),'parts':[{'part_code':'TST-SMR-1','quantity':1,'fitted_serial_no':NEW,'faulty_serial_no':FLT}]})
chk('engineer replaced SMR; faulty serial in van stock',r[0]==200 and any(s['serial_no']==FLT and s['stock_status']=='Faulty' for s in call('GET',f"/inventory/stock?location_id={ENP['id']}",EN)[1]['serials']),r)
# 10.1 return orders
chk('return order from Main Store refused',call('POST','/repair/return-orders',STO,{'from_location_id':MS['id'],'lines':[{'part_code':'TST-SMR-1','qty':1,'serials':FLT}]})[0]==400)
r=call('POST','/repair/return-orders',EN,{'from_location_id':ENP['id'],'lines':[{'part_code':'TST-SMR-1','qty':1,'serials':FLT}]})
chk('RO engineer → SCH',r[0]==200 and r[1]['transfer_number'].startswith('RO') and r[1]['to']==SCHP['name'],r)
chk('SCH receives RO',call('POST',f"/inventory/transfers/{r[1]['id']}/receive",SCH,{})[0]==200)
r=call('POST','/repair/return-orders',SCH,{'from_location_id':SCHP['id'],'lines':[{'part_code':'TST-SMR-1','qty':1,'serials':FLT}]})
chk('RO SCH → Main Store',r[0]==200 and r[1]['to']==MS['name'],r)
call('POST',f"/inventory/transfers/{r[1]['id']}/receive",STO,{})
sf=call('GET','/repair/store-faulty',STO)[1]
chk('Main Store faulty list shows item with its case',any(s['serial_no']==FLT and s['case_number']==caseno for s in sf['serials']),[s for s in sf['serials'] if s['serial_no']==FLT])
# 10.3 service order
chk('SCH cannot send service order',call('POST','/repair/service-orders',SCH,{'lines':[{'part_code':'TST-SMR-1','qty':1,'serials':FLT}]})[0]==403)
r=call('POST','/repair/service-orders',STO,{'from_location_id':MS['id'],'lines':[{'part_code':'TST-SMR-1','qty':1,'serials':FLT}]})
chk('service order Main Store → NRC',r[0]==200 and r[1]['transfer_number'].startswith('SO'),r)
chk('NRC receives',call('POST',f"/inventory/transfers/{r[1]['id']}/receive",NRC,{})[0]==200)
jobs=call('GET','/repair/jobs?view=pending',NRC)[1]; J=[j for j in jobs if j['serial_no']==FLT]
chk('repair job made with fault reported, customer, circle',len(J)==1 and 'burning' in (J[0]['fault_reported'] or '') and J[0]['circle_name'],J)
jid=J[0]['id']; me=int(sql("select id from users where user_id='test.nrc'"))
chk('assign to non-NRC user refused',call('POST',f'/repair/jobs/{jid}/assign',NRC,{'user_id':3})[0]==400)
chk('assign to repair engineer',call('POST',f'/repair/jobs/{jid}/assign',NRC,{'user_id':me})[0]==200)
call('POST','/inventory/adjust',A,{'location_id':NP['id'],'part_code':'TST-COMP-1','qty':10,'opening':True,'reason':'test'})
call('POST','/inventory/adjust',A,{'location_id':NP['id'],'part_code':'TST-COMP-2','qty':5,'opening':True,'reason':'test'})
def compqty(code):
    st=call('GET',f"/inventory/stock?location_id={NP['id']}",NRC)[1]['stock']; return sum(float(x['qty']) for x in st if x['part_code']==code and x['stock_status']=='OK')
c0=compqty('TST-COMP-1')
chk('store user cannot repair',call('POST',f'/repair/jobs/{jid}/repair',STO,{'result':'OK','fault_found':'FAN_FAIL','resolution':'x'})[0]==403)
chk('fault not in Problem Master refused',call('POST',f'/repair/jobs/{jid}/repair',NRC,{'result':'OK','fault_found':'MADE_UP','resolution':'x'})[0]==400)
chk('part not in BOM refused',call('POST',f'/repair/jobs/{jid}/repair',NRC,{'result':'OK','fault_found':'TRACK_PCB_BURNT','resolution':'x','parts':[{'part_code':'TST-COMP-2','board_position':'PFC','qty':1}]})[0]==400)
chk('wrong board position refused',call('POST',f'/repair/jobs/{jid}/repair',NRC,{'result':'OK','fault_found':'TRACK_PCB_BURNT','resolution':'x','parts':[{'part_code':'TST-COMP-1','board_position':'DCDC','qty':1}]})[0]==400)
r=call('POST',f'/repair/jobs/{jid}/repair',NRC,{'result':'OK','fault_found':'TRACK_PCB_BURNT','sub_fault':'SMR_SHUNT_TRACK','resolution':'Shunt track rebuilt','pca_part_code':'TST-COMP-2','parts':[{'part_code':'TST-COMP-1','board_position':'PFC','qty':2}]})
chk('repair OK → Awaiting QC',r[0]==200 and r[1]['status']=='Awaiting QC',r)
chk('components used from NRC stock',compqty('TST-COMP-1')==c0-2)
chk('QC fail needs fault',call('POST',f'/repair/jobs/{jid}/qc',NRC,{'heat_run':'FAIL'})[0]==400)
r=call('POST',f'/repair/jobs/{jid}/qc',NRC,{'heat_run':'FAIL','qc_fault':'Trips after 2 hours','qc_rework':'Change PFC caps'})
chk('QC fail → back for re-work (round 2)',r[0]==200 and r[1]['status']=='Assigned' and call('GET',f'/repair/jobs/{jid}',NRC)[1]['round_no']==2,r)
call('POST',f'/repair/jobs/{jid}/repair',NRC,{'result':'OK','fault_found':'PFC_SECTION_FAIL','resolution':'PFC caps changed','parts':[{'part_code':'TST-COMP-1','board_position':'PFC','qty':1}]})
r=call('POST',f'/repair/jobs/{jid}/qc',NRC,{'heat_run':'PASS','final_status':'OK'})
chk('QC pass → Done, OK',r[0]==200 and r[1]['final_status']=='OK',r)
st_=[s for s in call('GET',f"/inventory/stock?location_id={NP['id']}",NRC)[1]['serials'] if s['serial_no']==FLT]
chk('item now OK at NRC',st_ and st_[0]['stock_status']=='OK',st_)
chk('correction needs reason',call('POST',f'/repair/jobs/{jid}/correct',NRC,{'final_status':'BER'})[0]==400)
call('POST',f'/repair/jobs/{jid}/correct',NRC,{'final_status':'BER','reason':'wrong entry test'})
chk('correction → BER in stock',[s for s in call('GET',f"/inventory/stock?location_id={NP['id']}",NRC)[1]['serials'] if s['serial_no']==FLT][0]['stock_status']=='BER')
call('POST',f'/repair/jobs/{jid}/correct',NRC,{'final_status':'OK','reason':'back to OK'})
d=call('GET',f'/repair/jobs/{jid}',NRC)[1]
chk('job history and parts kept (2 rounds)',len(d['parts'])==2 and len(d['history'])>=6 and d['parts'][0]['board_position']=='PFC',(len(d['parts']),len(d['history'])))
r=call('POST','/repair/send-back',NRC,{'job_ids':[jid]}); chk('send back to Main Store',r[0]==200,r)
chk('job Sent Back',call('GET',f'/repair/jobs/{jid}',NRC)[1]['status']=='Sent Back')
call('POST',f"/inventory/transfers/{r[1]['id']}/receive",STO,{})
sf=call('GET','/repair/store-faulty',STO)[1]; it=[s for s in sf['serials'] if s['serial_no']==FLT]
chk('back at Main Store as OK Refurbished',it and it[0]['stock_status']=='OK' and it[0]['is_refurbished']==1,it)
# 10.2 customer material
cin={'customer_name':'Test Customer','challan_number':'CCH'+tag,'challan_date':str(date.today()),'docket_number':'DK'+tag,'part_code':'TST-SMR-1','serial_no':'CUST'+tag,'fault_reported':'No output','lot_no':'LOT1','warranty_status':'Out of Warranty','circle_id':11}
chk('customer IN: future challan date refused',call('POST','/repair/customer-items',NRC,{**cin,'challan_date':str(date.today()+timedelta(days=2))})[0]==400)
r=call('POST','/repair/customer-items',NRC,cin); chk('customer IN → repair job',r[0]==200 and r[1]['job'],r); ci=r[1]['id']
chk('same serial in twice refused',call('POST','/repair/customer-items',NRC,cin)[0]==400)
cj=[j for j in call('GET','/repair/jobs?view=pending',NRC)[1] if j['serial_no']=='CUST'+tag][0]
chk('customer OUT before repair refused',call('POST',f'/repair/customer-items/{ci}/out',NRC,{'dispatch_date':str(date.today()),'dispatch_challan_no':'OUT'+tag})[0]==400)
call('POST',f"/repair/jobs/{cj['id']}/repair",NRC,{'result':'BER','fault_found':'WATER_THIRD_PARTY','resolution':'Water damage, beyond repair'})
r=call('POST',f'/repair/customer-items/{ci}/out',NRC,{'dispatch_date':str(date.today()),'dispatch_challan_no':'OUT'+tag,'dispatch_docket_no':'DD'+tag})
chk('customer OUT after BER → Returned to Customer',r[0]==200 and call('GET',f"/repair/jobs/{cj['id']}",NRC)[1]['status']=='Returned to Customer',r)
chk('customer material is not company stock',not any(s['serial_no']=='CUST'+tag for s in call('GET',f"/inventory/stock?location_id={NP['id']}",NRC)[1]['serials']))
chk('send back refuses customer material',call('POST','/repair/send-back',NRC,{'job_ids':[cj['id']]})[0]==400)
# 10.13 BER re-issue
BER=f'BER{tag}'
call('POST','/inventory/adjust',A,{'location_id':MS['id'],'part_code':'TST-SMR-1','qty':1,'serials':BER,'stock_status':'BER','reason':'test BER item'})
chk('re-issue of a non-BER item refused',call('POST','/repair/ber-reissue',STO,{'part_code':'TST-SMR-1','serial_no':FLT,'reason':'x'})[0]==400)
r=call('POST','/repair/ber-reissue',STO,{'part_code':'TST-SMR-1','serial_no':BER,'reason':'Inspection team (Finance + R&D) go-ahead'}); chk('BER re-issue raised',r[0]==200,r)
def approve_all(obj,oid):
    for tok in [HOD,FIN]:
        mine=[x for x in call('GET','/approvals/mine',tok)[1] if x['object_type']==obj and x['object_id']==oid]
        if mine: call('POST',f"/approvals/requests/{mine[0]['id']}/act",tok,{'action':'APPROVE','remarks':'ok'})
approve_all('ber_reissue_requests',r[1]['id'])
st_=[s for s in call('GET','/repair/store-faulty',STO)[1]['serials'] if s['serial_no']==BER]
chk('after HOD + Finance approval BER item is Faulty again',st_ and st_[0]['stock_status']=='Faulty',st_)
# 10.14 yearly scrapping
SCR=f'SCR{tag}'
call('POST','/inventory/adjust',A,{'location_id':MS['id'],'part_code':'TST-SMR-1','qty':1,'serials':SCR,'stock_status':'SCRAP','reason':'test scrap'})
call('POST','/inventory/adjust',A,{'location_id':MS['id'],'part_code':'TST-COMP-1','qty':3,'stock_status':'SCRAP','reason':'test scrap'})
c=call('GET','/repair/scrap',STO)[1]; chk('scrap list',any(s['serial_no']==SCR for s in c['serials']) and any(x['part_code']=='TST-COMP-1' for x in c['counted']),c)
r=call('POST','/repair/scrap/batches',STO,{'remarks':'yearly scrapping test'}); chk('scrap batch raised with value',r[0]==200 and r[1]['total_value']>=8150,r)
chk('second batch while one waits refused',call('POST','/repair/scrap/batches',STO,{})[0]==400)
approve_all('scrap_batches',r[1]['id'])
c=call('GET','/repair/scrap',STO)[1]
chk('approved → scrap items gone from stock',not c['serials'] and not c['counted'],c)
chk('batch marked scrapped',[b for b in call('GET','/repair/scrap/batches',STO)[1] if b['id']==r[1]['id']][0]['scrapped_at'] is not None)
print('RESULT',ok)
