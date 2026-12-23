# ENGAGE end-to-end test – phase06 closure claims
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

print('perms',perm('Service Centre Head (SCH)',[{'object_name':'case_documents','can_view':1,'can_edit':1}],['case_closure']),
 perm('Commercial',[{'object_name':'case_invoicing','can_view':1,'can_edit':1},{'object_name':'foc_billing','can_view':1,'can_edit':1}],['case_closure']),
 perm('Finance',[{'object_name':'claim_posting','can_view':1,'can_edit':1}],['case_closure']))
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

# A: CM, fixed pay-out, payable, Finance approves, posted in SAP; parts → FOC
cA,vA=new_visit()
r=complete(vA); chk('A complete',r[0]==200,r)
x=visit(vA)
chk('A claim Claimed, pay-out Fixed, work Pending',(x['claim_status'],x['payout_type'],x['service_review_status'])==('Claimed','Fixed pay-out','Pending SCH Review'),(x['claim_status'],x['payout_type'],x['service_review_status']))
chk('A claim waits with SCH',x['payout'] and x['payout']['waiting_with']=='Test SCH',x.get('payout'))
k=case(cA); chk('A case Closed / Resolved, FOC pending',(k['status'],k['stage'],k['foc_status'])==('Closed','Resolved','Pending FOC Billing'),(k['status'],k['stage'],k.get('foc_status')))
chk('A engineer cannot review own visit',call('POST',f'/closure/visits/{vA}/review',EN,{'service':'ACCEPT','claim':'PAY'})[0]==403)
chk('A non payable needs reason',call('POST',f'/closure/visits/{vA}/review',U['sch'],{'service':'ACCEPT','claim':'NON_PAYABLE'})[0]==400)
r=call('POST',f'/closure/visits/{vA}/review',U['sch'],{'service':'ACCEPT','claim':'PAY'}); chk('A SCH accepts + pay',r[0]==200 and r[1]['service_review_status']=='Accepted' and r[1]['claim_status']=='Approved By SCH',r)
iid=visit(vA)['payout']['id']
chk('A now with Finance',any(i['id']==iid for i in call('GET','/approvals/mine',U['finance'])[1]))
call('POST',f'/approvals/requests/{iid}/act',U['finance'],{'action':'APPROVE'})
chk('A claim Approved By Finance',visit(vA)['claim_status']=='Approved By Finance')
tp=call('GET','/closure/to-post',U['finance'])[1]; chk('A in Finance to-post list',any(v['id']==vA for v in tp['visits']))
chk('A SCH cannot post',call('POST',f'/closure/claims/visit/{vA}/sap-posted',U['sch'],{'sap_document_no':'X'})[0]==403)
chk('A SAP doc required',call('POST',f'/closure/claims/visit/{vA}/sap-posted',U['finance'],{})[0]==400)
r=call('POST',f'/closure/claims/visit/{vA}/sap-posted',U['finance'],{'sap_document_no':'SAP-T-1'}); chk('A posted in SAP',r[0]==200 and visit(vA)['claim_status']=='Posted in SAP',r)
chk('A post twice refused',call('POST',f'/closure/claims/visit/{vA}/sap-posted',U['finance'],{'sap_document_no':'SAP-T-1'})[0]==400)
mc=call('GET','/closure/my-claims',EN)[1]; chk('A engineer sees claim in My claims',any(v['id']==vA and v['claim_status']=='Posted in SAP' for v in mc['visits']))
foc=call('GET','/closure/foc',U['commercial'])[1]; fa=[c for c in foc if c['id']==cA]
chk('A in FOC list with part',fa and fa[0]['parts'] and fa[0]['parts'][0]['part_code']==part,fa)
chk('A engineer cannot see FOC',call('GET','/closure/foc',EN)[0]==403)
r=call('POST',f'/closure/cases/{cA}/foc-billed',U['commercial'],{'document_no':'FOC-T-1'}); chk('A FOC billed',r[0]==200 and case(cA)['foc_status']=='FOC Billed',r)

# B: accept work, Non Payable
cB,vB=new_visit(); complete(vB,False)
chk('B no parts → FOC not needed',case(cB)['foc_status']=='No parts used')
r=call('POST',f'/closure/visits/{vB}/review',U['sch'],{'service':'ACCEPT','claim':'NON_PAYABLE','remarks':'warranty visit by customer fault'})
chk('B accepted, Non Payable',r[0]==200 and (r[1]['service_review_status'],r[1]['claim_status'])==('Accepted','Non Payable'),r)
chk('B request Closed',visit(vB)['payout']['status']=='Closed')
chk('B cannot resubmit',call('POST',f'/closure/visits/{vB}/resubmit',EN,{})[0]==400)

# C: reject → resubmit → accept
cC,vC=new_visit(); complete(vC,False)
chk('C reject needs reason',call('POST',f'/closure/visits/{vC}/review',U['sch'],{'service':'REJECT'})[0]==400)
r=call('POST',f'/closure/visits/{vC}/review',U['sch'],{'service':'REJECT','remarks':'report photo unreadable'})
chk('C rejected',r[0]==200 and (r[1]['service_review_status'],r[1]['claim_status'])==('Rejected - resubmit','Rejected By SCH'),r)
chk('C SCH cannot resubmit',call('POST',f'/closure/visits/{vC}/resubmit',U['sch'],{})[0]==403)
r=call('POST',f'/closure/visits/{vC}/resubmit',EN,{'work_done':'replaced module, photo retaken','report_attachment_id':photo(vC),'remarks':'clear photo'})
x=visit(vC); chk('C resubmitted, waits with SCH round 2',r[0]==200 and x['service_review_status']=='Pending SCH Review' and x['claim_status']=='Claimed' and x['payout']['round_no']==2,(r,x['service_review_status'],x['claim_status']))
r=call('POST',f'/closure/visits/{vC}/review',U['sch'],{'service':'ACCEPT','claim':'PAY'}); chk('C accepted after resubmit',r[0]==200 and r[1]['claim_status']=='Approved By SCH',r)

# D: invoiced case (PM): documents → invoice
cD,vD=new_visit('PM'); complete(vD,False)
k=case(cD); chk('D PM closed To be Invoiced',(k['status'],k['stage'])==('Closed','To be Invoiced'),(k['status'],k['stage']))
chk('D in SCH documents list',any(c['id']==cD for c in call('GET','/closure/documents',U['sch'])[1]))
chk('D invoice before documents refused',call('POST',f'/closure/cases/{cD}/invoice',U['commercial'],{'invoice_number':'INV-T','invoice_date':'2026-12-20'})[0]==400)
chk('D engineer cannot move documents',call('POST',f'/closure/cases/{cD}/document-stage',EN,{'stage':'DOCUMENT_RECEIVED'})[0]==403)
for st in ['DOCUMENT_AWAITED_CUSTOMER','DOCUMENT_IN_TRANSIT','DOCUMENT_RECEIVED']:
    r=call('POST',f'/closure/cases/{cD}/document-stage',U['sch'],{'stage':st,'remarks':'courier 123' if st=='DOCUMENT_IN_TRANSIT' else ''})
    chk(f'D stage {st}',r[0]==200,r)
chk('D left SCH documents list',not any(c['id']==cD for c in call('GET','/closure/documents',U['sch'])[1]))
chk('D in Commercial to-invoice',any(c['id']==cD for c in call('GET','/closure/to-invoice',U['commercial'])[1]))
chk('D engineer cannot invoice',call('POST',f'/closure/cases/{cD}/invoice',EN,{'invoice_number':'X','invoice_date':'2026-12-20'})[0]==403)
chk('D future date refused',call('POST',f'/closure/cases/{cD}/invoice',U['commercial'],{'invoice_number':'INV-T-'+str(cD),'invoice_date':'2030-01-01'})[0]==400)
r=call('POST',f'/closure/cases/{cD}/invoice',U['commercial'],{'invoice_number':'INV-T-'+str(cD),'invoice_date':'2026-12-20'})
k=case(cD); chk('D Invoiced with no. and date',r[0]==200 and k['stage']=='Invoiced' and k['invoice_number']=='INV-T-'+str(cD),(r,k['stage']))
cD2,vD2=new_visit('PM'); complete(vD2,False)
for st in ['DOCUMENT_RECEIVED']: call('POST',f'/closure/cases/{cD2}/document-stage',U['sch'],{'stage':st})
chk('D duplicate invoice no refused',call('POST',f'/closure/cases/{cD2}/invoice',U['commercial'],{'invoice_number':'INV-T-'+str(cD),'invoice_date':'2026-12-20'})[0]==400)

# E: normal pay-out (job outside own circle)
cE,vE=new_visit()
other=sql("select id from circles where id<>11 order by id limit 1")
sql(f"update service_appointments set circle_id={other} where id={vE}")
complete(vE,False)
x=visit(vE); chk('E pay-out Normal, no automatic claim',x['payout_type']=='Normal pay-out (Expenses)' and not x['payout'] and x['claim_status']=='To be Claimed',(x['payout_type'],x['payout'],x['claim_status']))
r=call('POST',f'/closure/visits/{vE}/review',U['sch'],{'service':'ACCEPT'}); chk('E SCH accepts work only',r[0]==200 and r[1]['service_review_status']=='Accepted',r)
chk('E amount required',call('POST',f'/closure/visits/{vE}/normal-claim',EN,{'description':'bus'})[0]==400)
chk('E normal claim refused on fixed visit',call('POST',f'/closure/visits/{vA}/normal-claim',EN,{'amount':100,'description':'bus'})[0]==400)
r=call('POST',f'/closure/visits/{vE}/normal-claim',EN,{'amount':850,'description':'bus + local taxi','expense_date':'2026-12-20'}); chk('E normal claim raised',r[0]==200,r)
eid=r[1].get('expense_id')
chk('E claim in Expenses',visit(vE)['claim_status']=='Claim in Expenses')
chk('E second claim refused',call('POST',f'/closure/visits/{vE}/normal-claim',EN,{'amount':1,'description':'x'})[0]==400)
inst=[i for i in call('GET','/approvals/mine',U['sch'])[1] if i['object_type']=='expenses' and int(i['object_id'])==eid][0]['id']
for k_ in ['sch','rsh','finance']: call('POST',f'/approvals/requests/{inst}/act',U[k_],{'action':'APPROVE'})
chk('E expense approved → visit Approved By Finance',visit(vE)['claim_status']=='Approved By Finance')
tp=call('GET','/closure/to-post',U['finance'])[1]
chk('E listed as expense, not as visit',any(e['id']==eid for e in tp['expenses']) and not any(v['id']==vE for v in tp['visits']))
r=call('POST',f'/closure/claims/expense/{eid}/sap-posted',U['finance'],{'sap_document_no':'SAP-T-2'})
chk('E expense posted → visit Posted in SAP',r[0]==200 and visit(vE)['claim_status']=='Posted in SAP',r)
mc=call('GET','/closure/my-claims',EN)[1]; chk('E engineer sees expense Posted',any(e['id']==eid and e['status']=='Posted in SAP' for e in mc['expenses']))
print('RESULT',ok)
print('test cases',cA,cB,cC,cD,cD2,cE)
