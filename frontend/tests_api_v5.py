import json,urllib.request,uuid,sys,io
sys.path.insert(0,'/tmp');
B="http://127.0.0.1:8000/api/v1"
def call(tok,m,p,b=None,raw=False):
    h={"Authorization":"Bearer "+tok} if tok else {};d=None
    if isinstance(b,bytes): d=b;h["Content-Type"]="multipart/form-data; boundary=XX"
    elif b is not None: d=json.dumps(b).encode();h["Content-Type"]="application/json"
    try:
        x=urllib.request.urlopen(urllib.request.Request(B+p,data=d,method=m,headers=h));t=x.read();return x.status,(t if raw else (json.loads(t) if t else None))
    except urllib.error.HTTPError as e:
        t=e.read();return e.code,t[:160]
def login(e,p="Motdepasse-Test-2026!"):return call(None,"POST","/auth/login/",{"email":e,"password":p})[1]["access"]
import time;S=str(int(time.time()));R=[]
ME=None
def chk(n,r,ok=(200,201,204)):
    R.append(r[0] in ok);print(("OK  " if r[0] in ok else "FAIL"),n,r[0],"" if r[0] in ok else str(r[1])[:200]);return r[1]
sf=login("gyn@t.sn") if False else login("inf@t.sn");adm=login("adm@t.sn");sup=login("sup@t.sn");gyn=login("gyn@t.sn")
ME=call(adm,"GET","/auth/me/")[1]
pid=call(sf,"GET","/patients/")[1]["results"]
print("patients visibles inf:",len(pid))
if not pid:
    pid=[{"id":str(uuid.uuid4())}];chk("patient",call(sf,"POST","/patients/",{"id":pid[0]["id"],"record_number":"D-2","first_name":"Mame","last_name":"Fall","birth_date":None,"phone":"","locality":""}))
pid=pid[0]["id"]
def mp(fields,fname="f.pdf",content=b"%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF"):
    o=b""
    for k,v in fields.items():o+=f'--XX\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode()
    return o+f'--XX\r\nContent-Disposition: form-data; name="file"; filename="{fname}"\r\nContent-Type: application/pdf\r\n\r\n'.encode()+content+b"\r\n--XX--\r\n"
did=str(uuid.uuid4())
d=chk("document upload",call(sf,"POST","/documents/",mp({"id":did,"patient":pid,"category":"report","title":"CR test","shared_with_patient":"true"})))
l=chk("document list ?patient",call(sf,"GET",f"/documents/?patient={pid}"));print("   docs:",l["count"] if isinstance(l,dict) else l)
dl=call(sf,"GET",f"/documents/{did}/download/",raw=True);chk("document download",dl);print("   contenu:",dl[1][:20])
chk("document upload gyn (non autorisé)",call(gyn,"POST","/documents/",mp({"id":str(uuid.uuid4()),"patient":pid,"category":"report","title":"x"})),ok=(400,403))
u=chk("user create",call(adm,"POST","/users/",{"email":"nouv"+S+"@t.sn","first_name":"Nou","last_name":"Veau","phone":"","role":"sage_femme","structure_id":ME["structure_id"],"password":"Motdepasse-Test-2026!"}))
chk("user patch",call(adm,"PATCH",f"/users/{u['id']}/",{"email":"nouv"+S+"@t.sn","first_name":"Nouveau","last_name":"Veau","phone":"77","role":"sage_femme","structure_id":ME["structure_id"]}))
chk("user deactivate/activate",call(adm,"POST",f"/users/{u['id']}/deactivate/",{}));chk("activate",call(adm,"POST",f"/users/{u['id']}/activate/",{}))
chk("admin create super_admin (attendu refusé?)",call(adm,"POST","/users/",{"email":"x"+S+"@t.sn","first_name":"a","last_name":"b","phone":"","role":"super_admin","structure_id":ME["structure_id"],"password":"Motdepasse-Test-2026!"}),ok=(400,403))
s=chk("structure create super",call(sup,"POST","/structures/",{"name":"Centre Nord","kind":"centre_sante","region":"Saint-Louis","district":""}))
chk("structure patch super",call(sup,"PATCH",f"/structures/{s['id']}/",{"name":"Centre Nord 2","kind":"centre_sante","region":"Saint-Louis","district":"D1"}))
chk("structure create admin (attendu refusé)",call(adm,"POST","/structures/",{"name":"Z","kind":"hopital","region":"","district":""}),ok=(403,))
ea=chk("urgence create super",call(sup,"POST","/patients/emergency-access/",{"patient_id":pid,"justification":"Hémorragie du post-partum, patiente non identifiée dans la structure","duration_minutes":30}))
chk("urgence list",call(sup,"GET","/patients/emergency-access/"));chk("urgence revoke",call(sup,"POST",f"/patients/emergency-access/{ea['id']}/revoke/",{}))
chk("urgence admin refusé",call(adm,"GET","/patients/emergency-access/"),ok=(403,))
# portail : créer patiente via register
r=call(None,"POST","/auth/register/",{"email":"pat"+S+"@t.sn","password":"Motdepasse-Test-2026!","first_name":"Pat","last_name":"Iente"});lc=call(sf,"POST",f"/patients/{pid}/link-code/",{});print("link-code",lc[0]);CODE=lc[1].get("code") if isinstance(lc[1],dict) else None
print("register",r[0],str(r[1])[:150])
if r[0] in(200,201):
    pt=login("pat"+S+"@t.sn");print("portal record non relié ->",call(pt,"GET","/portal/record/")[0]);chk("portal profile?",call(pt,"GET","/portal/profile/"),ok=(200,409))
    chk("appt patiente structures",call(pt,"GET","/structures/"))
    if CODE:
        chk("portal link",call(pt,"POST","/portal/link/",{"code":CODE}));rec=chk("portal record relié",call(pt,"GET","/portal/record/"));print("   clés:",list(rec)[:7] if isinstance(rec,dict) else rec)
        chk("portal profile patch",call(pt,"PATCH","/portal/profile/",{"phone":"771112233","locality":"Thiès","emergency_contact_name":"Fatou","emergency_contact_phone":"770000000","version":rec["profile"]["version"]}))
        chk("self-report relié",call(pt,"POST","/portal/self-reports/",{"id":str(uuid.uuid4()),"category":"question","content":"Puis-je prendre du fer ?"}));chk("self-reports list",call(pt,"GET","/portal/self-reports/"))
        chk("portal timeline",call(pt,"GET","/portal/timeline/"));chk("portal documents",call(pt,"GET","/portal/documents/"))
        chk("appt patiente demande",call(pt,"POST","/appointments/",{"structure":ME["structure_id"],"requested_start":"2027-01-20T09:00:00Z","reason":"CPN"}))
    
    chk("portal staff refusé",call(sf,"GET","/portal/record/"),ok=(403,))
print(f"{sum(R)}/{len(R)}")
