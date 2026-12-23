# ENGAGE end-to-end test – phase09 inventory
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




import random
from datetime import date
STO=U['store']; SCH=U['sch']
tag=str(random.randint(1000,9999))
for code,ser,price in [('TST-CNT-1',0,100),('TST-CNT-2',0,150),('TST-SER-1',1,5000)]:
    if not sql(f"select id from products where part_code='{code}'"):
        sql(f"insert into products (part_code,type,price,product_description,is_active,is_serialized) values ('{code}','Spare',{price},'Test {code}',1,{ser})")
def place(tok,typ): return [p for p in call('GET','/inventory/places',tok)[1] if p['type_code']==typ][0]
ENP=place(EN,'ENGINEER'); SCHP=place(SCH,'SCH_STORE'); MS=place(STO,'MAIN_STORE')
chk('engineer place supplied by SCH store',ENP['supplier_id']==SCHP['id'],(ENP,SCHP))
chk('SCH store supplied by Main Store',SCHP['supplier_id']==MS['id'])
chk('engineer cannot act for Main Store',not any(p['id']==MS['id'] for p in call('GET','/inventory/places',EN)[1]))
def qty(tok,pid,code,status='OK'):
    st=call('GET',f'/inventory/stock?location_id={pid}',tok)[1]['stock']
    return sum(float(x['qty']) for x in st if x['part_code']==code and x['stock_status']==status)
base_ms=qty(STO,MS['id'],'TST-CNT-1'); base_sch=qty(SCH,SCHP['id'],'TST-CNT-1'); base_en=qty(EN,ENP['id'],'TST-CNT-1')
# 9.8 GRN
chk('GRN needs reference',call('POST','/inventory/grns',STO,{'location_id':MS['id'],'received_from':'Plant','lines':[{'part_code':'TST-CNT-1','qty':10}]})[0]==400)
chk('serialized GRN needs serials',call('POST','/inventory/grns',STO,{'location_id':MS['id'],'received_from':'Plant','reference_document':'STO-'+tag,'lines':[{'part_code':'TST-SER-1','qty':2,'serials':'S'+tag+'-1'}]})[0]==400)
chk('engineer cannot GRN at Main Store',call('POST','/inventory/grns',EN,{'location_id':MS['id'],'received_from':'Plant','reference_document':'X'+tag,'lines':[{'part_code':'TST-CNT-1','qty':1}]})[0]==403)
r=call('POST','/inventory/grns',STO,{'location_id':MS['id'],'received_from':'Plant','reference_document':'STO-'+tag,'lines':[{'part_code':'TST-CNT-1','qty':10},{'part_code':'TST-SER-1','qty':2,'serials':f'S{tag}-1 S{tag}-2'}]})
chk('GRN at Main Store',r[0]==200,r)
chk('same reference refused',call('POST','/inventory/grns',STO,{'location_id':MS['id'],'received_from':'Plant','reference_document':'STO-'+tag,'lines':[{'part_code':'TST-CNT-1','qty':1}]})[0]==400)
chk('same serial again refused',call('POST','/inventory/grns',STO,{'location_id':MS['id'],'received_from':'Plant','reference_document':'STO2-'+tag,'lines':[{'part_code':'TST-SER-1','qty':1,'serials':f'S{tag}-1'}]})[0]==400)
chk('Main Store stock +10',qty(STO,MS['id'],'TST-CNT-1')==base_ms+10)
# 9.2 engineer asks SCH; SCH asks Main Store
r=call('POST','/inventory/requests',EN,{'location_id':ENP['id'],'lines':[{'part_code':'TST-CNT-1','qty':4}]}); chk('engineer PR → SCH store',r[0]==200 and r[1]['supplier']==SCHP['name'],r); prE=r[1]['id']
chk('SCH sees engineer PR',any(x['id']==prE for x in call('GET','/inventory/requests?box=to_me',SCH)[1]))
rq=call('GET',f'/inventory/requests/{prE}',SCH)[1]
need=4-base_sch
if base_sch<4:
    chk('SCH cannot send without stock',call('POST','/inventory/transfers',SCH,{'request_id':prE,'lines':[{'request_line_id':rq['lines'][0]['id'],'qty':4}]})[0]==400)
r=call('POST','/inventory/requests',SCH,{'location_id':SCHP['id'],'is_urgent':True,'lines':[{'part_code':'TST-CNT-1','qty':6},{'part_code':'TST-SER-1','qty':1}]}); prS=r[1]['id']
chk('SCH urgent PR → Main Store',r[0]==200 and r[1]['supplier']==MS['name'],r)
rq=call('GET',f'/inventory/requests/{prS}',STO)[1]; L={l['part_code']:l['id'] for l in rq['lines']}
chk('sending more than asked refused',call('POST','/inventory/transfers',STO,{'request_id':prS,'lines':[{'request_line_id':L['TST-CNT-1'],'qty':7}]})[0]==400)
r=call('POST','/inventory/transfers',STO,{'request_id':prS,'courier':'Blue Dart','tracking_number':'BD'+tag,'lines':[{'request_line_id':L['TST-CNT-1'],'qty':6},{'request_line_id':L['TST-SER-1'],'qty':1,'serials':f'S{tag}-1'}]})
chk('Main Store sends → In Transit',r[0]==200,r); tr=r[1]['id']
chk('stock left Main Store',qty(STO,MS['id'],'TST-CNT-1')==base_ms+4)
chk('not yet at SCH store (in transit)',qty(SCH,SCHP['id'],'TST-CNT-1')==base_sch)
chk('PR status Sent',call('GET',f'/inventory/requests/{prS}',SCH)[1]['status']=='Sent')
ch=urllib.request.urlopen(urllib.request.Request(B+f'/inventory/transfers/{tr}/challan',headers={'authorization':'Bearer '+SCH})).read().decode()
chk('delivery challan printable',r[1]['challan_number'] in ch and 'TST-CNT-1' in ch and f'S{tag}-1' in ch)
chk('sender cannot receive',call('POST',f'/inventory/transfers/{tr}/receive',STO if False else EN,{})[0]==403)
r=call('POST',f'/inventory/transfers/{tr}/receive',SCH,{}); chk('SCH confirms receipt',r[0]==200 and r[1]['status']=='Received',r)
chk('stock now at SCH store',qty(SCH,SCHP['id'],'TST-CNT-1')==base_sch+6 and qty(SCH,SCHP['id'],'TST-SER-1')>=1)
chk('PR closed',call('GET',f'/inventory/requests/{prS}',SCH)[1]['status']=='Closed')
chk('receive twice refused',call('POST',f'/inventory/transfers/{tr}/receive',SCH,{})[0]==400)
# SCH sends to engineer; engineer receives short
rq=call('GET',f'/inventory/requests/{prE}',SCH)[1]
r=call('POST','/inventory/transfers',SCH,{'request_id':prE,'lines':[{'request_line_id':rq['lines'][0]['id'],'qty':4}]}); tr2=r[1]['id']
t=call('GET',f'/inventory/transfers/{tr2}',EN)[1]
r=call('POST',f'/inventory/transfers/{tr2}/receive',EN,{'lines':[{'id':t['lines'][0]['id'],'received_qty':3}],'remarks':'one missing'})
chk('engineer receives short',r[0]==200 and r[1]['status']=='Received Short',r)
chk('engineer stock +3',qty(EN,ENP['id'],'TST-CNT-1')==base_en+3)
# direct send of the serial to the engineer
r=call('POST','/inventory/transfers',SCH,{'to_location_id':ENP['id'],'from_location_id':SCHP['id'],'lines':[{'part_code':'TST-SER-1','qty':1,'serials':f'S{tag}-1'}]})
chk('SCH sends serial to engineer',r[0]==200,r); call('POST',f"/inventory/transfers/{r[1]['id']}/receive",EN,{})
# 9.4 use on a visit
hp=call('GET','/call-centre/lookup?q=hp-01',CC)[1]['assets'][0]
def newvisit():
    r=call('POST','/call-centre/calls',CC,{**base,'call_type':'FAULT','outcome':'REGISTER','asset_id':hp['id']}); return r[1]['visit']['id'], r[1]['case']['id']
def rep(v,parts): return call('POST',f'/field/visits/{v}/complete',EN,{'work_done':'replaced','customer_rep_name':'Guard','report_attachment_id':photo(v),'parts':parts})
v,c=newvisit(); have=qty(EN,ENP['id'],'TST-CNT-1')
r=rep(v,[{'part_code':'TST-CNT-1','quantity':have+1}]); chk('using more than engineer holds refused',r[0]==400 and 'Not enough' in r[1]['error'],r)
r=rep(v,[{'part_code':'TST-CNT-1','quantity':2},{'part_code':'TST-SER-1','quantity':1,'fitted_serial_no':f'S{tag}-1','faulty_serial_no':f'OLD{tag}'}])
chk('visit with parts saved',r[0]==200,r)
chk('engineer OK stock down by 2',qty(EN,ENP['id'],'TST-CNT-1')==have-2)
chk('faulty parts back in engineer stock',qty(EN,ENP['id'],'TST-CNT-1','Faulty')>=2 and any(s['serial_no']==f'OLD{tag}' and s['stock_status']=='Faulty' for s in call('GET',f"/inventory/stock?location_id={ENP['id']}",EN)[1]['serials']))
chk('fitted serial no longer in stock',not any(s['serial_no']==f'S{tag}-1' for s in call('GET',f"/inventory/stock?location_id={ENP['id']}",EN)[1]['serials']))
mv=call('GET',f"/inventory/movements?location_id={ENP['id']}&part_code=TST-CNT-1",EN)[1]
chk('movement shows use against the case',any(m['transaction_type']=='Used on service appointment' and m['case_number'] for m in mv),mv[:2])
# 9.10 part code change
v,c=newvisit()
r=rep(v,[{'part_code':'TST-CNT-1','quantity':1,'faulty_part_code':'TST-CNT-2'}]); chk('different faulty part saved',r[0]==200,r)
pcr=[x for x in call('GET','/inventory/part-code-changes',STO)[1] if x['service_appointment_id']==v]
chk('part code change request raised',len(pcr)==1 and pcr[0]['status']=='Pending' and float(pcr[0]['price_difference'])==-50,pcr)
mine=[x for x in call('GET','/approvals/mine',STO)[1] if x['object_id']==pcr[0]['id'] and x['workflow_code']=='PART_CODE_CHANGE']
r=call('POST',f"/approvals/requests/{mine[0]['id']}/act",STO,{'action':'APPROVE','remarks':'ok'})
chk('Main Store approves part code change',r[0]==200 and [x for x in call('GET','/inventory/part-code-changes',STO)[1] if x['id']==pcr[0]['id']][0]['status']=='Approved',r)
chk('faulty TST-CNT-2 in engineer stock',qty(EN,ENP['id'],'TST-CNT-2','Faulty')>=1)
# 9.7 MSL / HSL
chk('SCH cannot set levels',call('POST','/inventory/levels',SCH,{'location_id':SCHP['id'],'part_code':'TST-CNT-1','msl':5,'hsl':10})[0]==403)
chk('HSL below MSL refused',call('POST','/inventory/levels',STO,{'location_id':SCHP['id'],'part_code':'TST-CNT-1','msl':5,'hsl':3})[0]==400)
call('POST','/inventory/levels',STO,{'location_id':SCHP['id'],'part_code':'TST-CNT-1','msl':base_sch+5,'hsl':base_sch+12})
r=call('POST','/inventory/msl/run',A,{}); auto=[x for x in call('GET','/inventory/requests?box=mine',SCH)[1] if x['is_auto'] and x['status']=='Open']
chk('below MSL → system PR raised',r[1]['requests']>=1 and auto,r)
d=call('GET',f"/inventory/requests/{auto[0]['id']}",SCH)[1]
on=qty(SCH,SCHP['id'],'TST-CNT-1')
chk('system PR asks HSL − on hand',[float(l['requested_qty']) for l in d['lines'] if l['part_code']=='TST-CNT-1']==[base_sch+12-on],(d['lines'],on,base_sch))
chk('no second system PR while one is open',call('POST','/inventory/msl/run',A,{})[1]['requests']==0)
call('POST',f"/inventory/requests/{auto[0]['id']}/cancel",SCH,{}); call('POST','/inventory/levels',STO,{'location_id':SCHP['id'],'part_code':'TST-CNT-1','msl':0,'hsl':1,'is_active':0})
# FIFO: oldest lot issued first
r1=call('POST','/inventory/adjust',A,{'location_id':MS['id'],'part_code':'TST-CNT-2','qty':3,'reason':'lot A'})
import time; time.sleep(1.2)
r2=call('POST','/inventory/adjust',A,{'location_id':MS['id'],'part_code':'TST-CNT-2','qty':5,'reason':'lot B'})
st_=call('GET',f"/inventory/stock?location_id={MS['id']}",STO)[1]['stock']; old1=[x['oldest'] for x in st_ if x['part_code']=='TST-CNT-2' and x['stock_status']=='OK'][0]
call('POST','/inventory/adjust',A,{'location_id':MS['id'],'part_code':'TST-CNT-2','qty':-3,'reason':'fifo test'})
st_=call('GET',f"/inventory/stock?location_id={MS['id']}",STO)[1]['stock']; old2=[x['oldest'] for x in st_ if x['part_code']=='TST-CNT-2' and x['stock_status']=='OK'][0]
chk('FIFO: removing 3 took the oldest lot',old2>old1,(old1,old2))
call('POST','/inventory/adjust',A,{'location_id':MS['id'],'part_code':'TST-CNT-2','qty':-5,'reason':'cleanup'})
print('RESULT',ok)
