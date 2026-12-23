// Field metadata transcribed from MasterDataModuleFields- Updated.xlsx.
// This is the starting schema for dedicated master forms; lookup options are loaded from APIs.
export type FieldKind = 'text'|'email'|'tel'|'number'|'date'|'password'|'textarea'|'select'|'lookup'|'multilookup'|'checkbox'|'formula';
export interface MasterField { section:string; label:string; kind:FieldKind; required?:boolean; lookup?:string; options?:string[]; readonly?:boolean; }
export const MASTER_FIELDS: Record<string, MasterField[]> = {
  'Parent Account': [
    {section:'General Information',label:'Account Name',kind:'text',required:true},
    {section:'General Information',label:'Parent Account',kind:'lookup',lookup:'parent-accounts'},
    {section:'General Information',label:'SAP Customer No.',kind:'text'},
    {section:'General Information',label:'Parent Customer',kind:'lookup',lookup:'parent-customers'},
    {section:'General Information',label:'Category',kind:'select',options:['Customer','Vendor','Partner']},
    {section:'General Information',label:'Type',kind:'select',options:['Direct','Indirect']},
    {section:'General Information',label:'Phone',kind:'tel'},{section:'General Information',label:'Email ID',kind:'email'},
    {section:'General Information',label:'Description',kind:'textarea'},
    ...['Billing Information','Shipping Information'].flatMap(section=>[
      {section,label:'Address',kind:'text' as const},{section,label:'Street',kind:'text' as const},
      {section,label:'City',kind:'lookup' as const,lookup:'cities'},{section,label:'Country',kind:'lookup' as const,lookup:'countries'},
      {section,label:'State',kind:'lookup' as const,lookup:'states'},{section,label:'Postal Code',kind:'text' as const}
    ])
  ],
  'Account': [],
  'Parent Customer': [{section:'Information',label:'Name',kind:'text',required:true}],
  'Boarding, Lodging & DA (Grade)': [
    {section:'Information',label:'Name',kind:'text',required:true},
    ...['Lodging','Boarding'].flatMap(section=>['A','B','C'].map(city=>({section,label:`Class ${city} city Amount`,kind:'number' as const}))),
    {section:'Travelling Charges',label:'Two Wheeler Charges (/Km)',kind:'number'},
    {section:'Travelling Charges',label:'Four Wheeler Charges (/Km)',kind:'number'}
  ],
  'Legal Entity (Service Center)': [{section:'Information',label:'Name',kind:'text',required:true},{section:'Information',label:'Type',kind:'select',options:['Service Center','Vendor','Internal']},{section:'Information',label:'Fixed Payout',kind:'number'}],
  'Contact': [
    {section:'General Information',label:'Account',kind:'lookup',lookup:'accounts',required:true},
    {section:'General Information',label:'Employee Code',kind:'text'},{section:'General Information',label:'Salutation',kind:'select',options:['Mr.','Ms.','Mrs.','Dr.']},
    {section:'General Information',label:'First Name',kind:'text',required:true},{section:'General Information',label:'Middle Name',kind:'text'},{section:'General Information',label:'Last Name',kind:'text'},
    {section:'General Information',label:'Contact Type',kind:'select',options:['Employee','Vendor','Customer','Partner']},
    {section:'General Information',label:'Mobile',kind:'tel',required:true},{section:'General Information',label:'Phone',kind:'tel'},{section:'General Information',label:'Fax',kind:'text'},
    {section:'General Information',label:'Email ID',kind:'email'},{section:'General Information',label:'Department',kind:'text'},
    {section:'General Information',label:'Designation',kind:'select',options:['Engineer','Manager','Executive','Commercial','Finance','Other']},
    {section:'General Information',label:'Grade',kind:'lookup',lookup:'grades'},{section:'General Information',label:'Legal Entity',kind:'lookup',lookup:'legal-entities'},
    {section:'General Information',label:'Business Place',kind:'select',options:['Jaipur','Delhi','Mumbai','Bengaluru','Other']},
    ...['Address','Street','City','Country','State','Postal Code'].map(label=>({section:'Address Information',label,kind:(['City','Country','State'].includes(label)?'lookup':'text') as FieldKind,lookup:label.toLowerCase()+'s'}))
  ],
  'Location': [{section:'Information',label:'Name',kind:'text',required:true},{section:'Information',label:'Parent Location',kind:'lookup',lookup:'locations'},{section:'Information',label:'Location Type',kind:'select',options:['Warehouse','Service Centre','Plant','Mobile','Customer Site']},{section:'Information',label:'Plant',kind:'text'},{section:'Information',label:'Legal Entity',kind:'lookup',lookup:'legal-entities'},{section:'Information',label:'Inventory Location',kind:'checkbox'},{section:'Information',label:'Mobile Location',kind:'checkbox'}],
  'User': [{section:'Information',label:'Account',kind:'lookup',lookup:'accounts'},{section:'Information',label:'Contact',kind:'lookup',lookup:'contacts'},{section:'Information',label:'Password',kind:'password',required:true},{section:'Information',label:'Confirm Password',kind:'password',required:true},{section:'Information',label:'Role',kind:'lookup',lookup:'roles',required:true},{section:'Information',label:'Profile',kind:'lookup',lookup:'profiles',required:true},{section:'Information',label:'Location',kind:'lookup',lookup:'locations'},{section:'Information',label:'Resource Type',kind:'select',options:['Employee','Vendor','Engineer','Call Centre','Commercial','Finance']},{section:'Information',label:'Manager',kind:'lookup',lookup:'users'},{section:'Information',label:'Approval Manager',kind:'lookup',lookup:'users'}],
  'Zone': [{section:'Information',label:'Zone Name',kind:'text',required:true}],
  'Circle': [{section:'Information',label:'Circle Name',kind:'text',required:true},{section:'Information',label:'Zone',kind:'lookup',lookup:'zones',required:true},{section:'Information',label:'Country',kind:'lookup',lookup:'countries'},{section:'Information',label:'Circle Manager (choose at least one)',kind:'multilookup',lookup:'users'},{section:'Information',label:'Battery Division',kind:'lookup',lookup:'divisions'},{section:'Information',label:'Power Division',kind:'lookup',lookup:'divisions'},{section:'Information',label:'EV Division',kind:'lookup',lookup:'divisions'}],
  'Service Resource': [{section:'Information',label:'Name',kind:'text',required:true},{section:'Information',label:'Resource Type',kind:'select',options:['Employee','Vendor','Engineer','Technician']},{section:'Information',label:'User',kind:'lookup',lookup:'users'},{section:'Information',label:'Location',kind:'lookup',lookup:'locations'},{section:'Information',label:'Contact',kind:'lookup',lookup:'contacts'},{section:'Information',label:'isActive',kind:'checkbox'}],
  'Site': [{section:'Information',label:'Account',kind:'lookup',lookup:'accounts',required:true},{section:'Information',label:'Site ID',kind:'text',required:true},{section:'Information',label:'Site Name',kind:'text',required:true},{section:'Information',label:'Infra ID',kind:'text'},{section:'Information',label:'Service Center',kind:'lookup',lookup:'legal-entities'},{section:'Information',label:'Service Resource',kind:'lookup',lookup:'service-resources'},{section:'Geographical Information',label:'Circle',kind:'lookup',lookup:'circles',required:true},{section:'Geographical Information',label:'Cluster',kind:'lookup',lookup:'clusters'},{section:'Geographical Information',label:'Site Address',kind:'textarea'},{section:'Geographical Information',label:'Site Description',kind:'textarea'}],
  'Product': [{section:'Information',label:'Part Code',kind:'text',required:true},{section:'Information',label:'Type',kind:'select',options:['Product','Component','Service']},{section:'Information',label:'Product Family',kind:'lookup',lookup:'product-families'},{section:'Information',label:'Product Sub Family',kind:'lookup',lookup:'product-sub-families'},{section:'Information',label:'Price',kind:'number'},{section:'Information',label:'Product Description',kind:'textarea'}],
  'Asset': [{section:'Information',label:'Serial No.',kind:'text',required:true},{section:'Information',label:'Part Code',kind:'lookup',lookup:'products',required:true},{section:'Information',label:'Account',kind:'lookup',lookup:'accounts',required:true},{section:'Information',label:'Site',kind:'lookup',lookup:'sites'},{section:'Information',label:'Status',kind:'select',options:['Installed','In Stock','Faulty','Under Repair','Returned','Retired']},{section:'Information',label:'Plant',kind:'lookup',lookup:'plants'},{section:'Information',label:'Remark',kind:'textarea'},{section:'Warranty Information',label:'Purchase Date',kind:'date'},{section:'Warranty Information',label:'Install Date',kind:'date'},{section:'Warranty Information',label:'Warranty from DOD (Months)',kind:'number'},{section:'Warranty Information',label:'Warranty from Install Date (Months)',kind:'number'},{section:'Warranty Information',label:'Warranty Expiry Date',kind:'formula',readonly:true}]
};
MASTER_FIELDS['Account'] = MASTER_FIELDS['Parent Account'].map(f=>({...f}));
