# Phase 9: the test engineer needs stock before using parts on a visit (opening stock loaded by admin)
def stock_engineer(A, EN, part_code, qty=20):
    pl=[p for p in call('GET','/inventory/places',EN)[1] if p['type_code']=='ENGINEER']
    r=call('POST','/inventory/adjust',A,{'location_id':pl[0]['id'],'part_code':part_code,'qty':qty,'opening':True,'reason':'test opening stock'})
    if r[0]!=200: print('STOCK LOAD FAILED',r)
