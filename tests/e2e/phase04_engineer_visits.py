# ENGAGE end-to-end test – phase04 engineer visits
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


import urllib.request, sys
def upload(tok, said, path):
    req=urllib.request.Request(B+f'/field/visits/{said}/report-photo?filename=report.jpg',method='POST',data=open(path,'rb').read(),headers={'content-type':'image/jpeg','authorization':'Bearer '+tok})
    try:
        with urllib.request.urlopen(req) as r: return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read())
CC=login('test.cc',env['TEST_CC_PASSWORD']); E=login('test.engineer',env['TEST_ENGINEER_PASSWORD']); S=login('test.sch',env['TEST_SCH_PASSWORD']); R=login('test.rsh',env['TEST_RSH_PASSWORD'])
base=dict(caller_name='Ravi',caller_mobile='9800000000',checklist={'fault_observed':'Rectifier alarm'})
reg=lambda t,ct='FAULT',aid=1,**k: call('POST','/call-centre/calls',CC,{**base,'call_type':ct,'outcome':'REGISTER','asset_id':aid,**k})[1]
# 4.1 auto
r=reg(1); v=r['visit']; print('1 register CM → visit',v['appointment_number'],'engineer',v['engineer_user_id'],'| case stage:',call('GET',f"/cases/{r['case']['id']}",A)[1]['stage'])
jobs=call('GET','/field/my-jobs',E)[1]; print('  engineer jobs:',len(jobs),'| first:',jobs[0]['appointment_number'],jobs[0]['status'])
print('  SCH board open:',len(call('GET','/field/board',S)[1]),'| CC board:',call('GET','/field/board',CC)[0])
# 4.3 phone fix
r1=reg(1); s1=r1['visit']['id']
print('2 phone fix:',call('POST',f'/field/visits/{s1}/phone-fix',E,{'remarks':'Reset controller over call'})[1],'| case:',(lambda k:(k['status'],k['stage']))(call('GET',f"/cases/{r1['case']['id']}",A)[1]))
print('  again:',call('POST',f'/field/visits/{s1}/phone-fix',E,{'remarks':'x'})[1])
print('  other engineer (sch tries):',call('POST',f"/field/visits/{r['visit']['id']}/phone-fix",S,{'remarks':'x'})[0])
# 4.5 complete with report
sid=r['visit']['id']
print('3 complete w/o photo:',call('POST',f'/field/visits/{sid}/complete',E,{'work_done':'Replaced SMR','customer_rep_name':'Mr A'})[1])
print('  upload by sch:',upload(S,sid,os.path.join(os.path.dirname(os.path.abspath(__file__)),'sample_report.jpg'))[0])
up=upload(E,sid,os.path.join(os.path.dirname(os.path.abspath(__file__)),'sample_report.jpg')); print('  upload:',up)
print('  bad part:',call('POST',f'/field/visits/{sid}/complete',E,{'work_done':'Replaced SMR','customer_rep_name':'Mr A','report_attachment_id':up[1]['id'],'parts':[{'part_code':'NOPE'}]})[1])
pc='58758'
exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'stock_eng.py')).read()); stock_engineer(A, E, pc)
print('  complete:',call('POST',f'/field/visits/{sid}/complete',E,{'work_done':'Replaced SMR','customer_rep_name':'Mr A','report_attachment_id':up[1]['id'],'parts':[{'part_code':pc,'quantity':1,'faulty_serial_no':'F1','fitted_serial_no':'N1'}]})[1])
vv=call('GET',f'/field/visits/{sid}',S)[1]; print('  visit:',vv['status'],vv['claim_status'],'parts',len(vv['parts']),'| case:',(lambda k:(k['status'],k['stage']))(call('GET',f"/cases/{r['case']['id']}",A)[1]))
print('  photo download by SCH:',urllib.request.urlopen(urllib.request.Request(B+f"/field/attachments/{up[1]['id']}",headers={'authorization':'Bearer '+S})).status)
# PM → To be invoiced
r2=reg(1,'PM'); s2=r2['visit']['id']; u2=upload(E,s2,os.path.join(os.path.dirname(os.path.abspath(__file__)),'sample_report.jpg'))[1]['id']
call('POST',f'/field/visits/{s2}/complete',E,{'work_done':'PM done','customer_rep_name':'Mr B','report_attachment_id':u2})
print('4 PM closed:',(lambda k:(k['status'],k['stage']))(call('GET',f"/cases/{r2['case']['id']}",A)[1]))
# 4.6 incomplete + revisit
r3=reg(1); s3=r3['visit']['id']
print('5 incomplete no owner:',call('POST',f'/field/visits/{s3}/not-done',E,{'reason':'Battery bank weak','request_revisit':True})[1])
print('  incomplete:',call('POST',f'/field/visits/{s3}/not-done',E,{'reason':'Battery bank weak','request_revisit':True,'issue_owner':'CUSTOMER','parts':[{'part_code':pc}]})[1])
print('  RSH early:',call('POST',f'/field/visits/{s3}/revisit-decision',R,{'decision':'APPROVE'})[1])
print('  SCH queue:',[x['appointment_number'] for x in call('GET','/field/revisits',S)[1]])
print('  SCH approve:',call('POST',f'/field/visits/{s3}/revisit-decision',S,{'decision':'APPROVE','remarks':'ok'})[1])
print('  RSH queue:',[x['appointment_number'] for x in call('GET','/field/revisits',R)[1]])
d=call('POST',f'/field/visits/{s3}/revisit-decision',R,{'decision':'APPROVE','remarks':'go'})[1]; print('  RSH approve:',d['revisit_status'],'next',d['next']['appointment_number'])
n=call('GET',f"/field/visits/{d['next']['id']}",E)[1]; print('  2nd visit:',n['visit_no'],n['status'],'chargeable',n['is_chargeable'],n['issue_owner'])
u3=upload(E,n['id'],os.path.join(os.path.dirname(os.path.abspath(__file__)),'sample_report.jpg'))[1]['id']; call('POST',f"/field/visits/{n['id']}/complete",E,{'work_done':'Fixed','customer_rep_name':'Mr C','report_attachment_id':u3})
print('  2nd visit done:',call('GET',f"/field/visits/{n['id']}",E)[1]['status'],'| case:',call('GET',f"/cases/{r3['case']['id']}",A)[1]['stage'])
# reject path + cannot complete
r4=reg(1); s4=r4['visit']['id']; call('POST',f'/field/visits/{s4}/not-done',E,{'reason':'x','request_revisit':True,'issue_owner':'EXICOM'})
print('6 SCH reject no reason:',call('POST',f'/field/visits/{s4}/revisit-decision',S,{'decision':'REJECT'})[1],'| with reason:',call('POST',f'/field/visits/{s4}/revisit-decision',S,{'decision':'REJECT','remarks':'Use phone'})[1])
r5=reg(1); print('7 cannot complete:',call('POST',f"/field/visits/{r5['visit']['id']}/not-done",E,{'kind':'CANNOT_COMPLETE','reason':'Site locked'})[1])
# unassigned + manual assign
call('PATCH','/service_resources/2',A,{'is_active':0})
r6=reg(1,'INSTALLATION'); s6=r6['visit']['id']; print('8 no engineer:',r6['visit']['engineer_user_id'],call('GET',f'/field/visits/{s6}',S)[1]['status'],'| case:',call('GET',f"/cases/{r6['case']['id']}",A)[1]['stage'])
call('PATCH','/service_resources/2',A,{'is_active':1})
eng=call('GET','/field/engineers?circle_id=11',S)[1]; print('  engineers:',[(e['name'],e['open_jobs']) for e in eng])
print('  assign:',call('POST',f'/field/visits/{s6}/assign',S,{'engineer_user_id':eng[0]['user_id']})[1],'| case:',call('GET',f"/cases/{r6['case']['id']}",A)[1]['stage'])
print('  engineer assigns:',call('POST',f'/field/visits/{s6}/assign',E,{'engineer_user_id':3})[0])
# 4.7 exceptional without SA
r7=call('POST','/call-centre/calls',CC,{**base,'call_type':'FAULT','outcome':'REGISTER','site_id':1,'reported_serial_no':'NOSTICKER'})[1]
print('9 engineer sees exceptional:',[x['case_number'] for x in call('GET','/field/exceptional',E)[1]][:2])
w=call('POST',f"/field/cases/{r7['case']['id']}/visit-without-sa",E); print('  visit without SA:',w[0],w[1].get('appointment_number'))
print('  non-exceptional:',call('POST',f"/field/cases/{r6['case']['id']}/visit-without-sa",E)[1])
cf=call('POST',f"/call-centre/cases/{r7['case']['id']}/confirm-asset",S,{'asset_id':1}); print('  SCH confirm:',cf[1].get('stage'),'| visits on case:',len([x for x in call('GET','/field/board?open=0',S)[1] if x['case_id']==r7['case']['id']]))
print('10 my stock:',call('GET','/field/my-stock',E))
print('11 engineer sees SA list:',call('GET','/service_appointments?limit=200',E)[1]['pagination']['total'],'| admin:',call('GET','/service_appointments?limit=200',A)[1]['pagination']['total'])
