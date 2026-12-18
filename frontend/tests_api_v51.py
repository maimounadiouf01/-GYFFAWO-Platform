import json,urllib.request,uuid,time
B="http://127.0.0.1:8000/api/v1";S=str(int(time.time()));PW="Motdepasse-Test-2026!"
def call(tok,m,p,b=None):
    h={"Authorization":"Bearer "+tok} if tok else {};d=None
    if b is not None:d=json.dumps(b).encode();h["Content-Type"]="application/json"
    try:
        x=urllib.request.urlopen(urllib.request.Request(B+p,data=d,method=m,headers=h));t=x.read();return x.status,(json.loads(t) if t else None)
    except urllib.error.HTTPError as e:
        t=e.read();
        try:return e.code,json.loads(t)
        except Exception:return e.code,t[:100]
def login(e,p=PW):return call(None,"POST","/auth/login/",{"email":e,"password":p})[1]["access"]
R=[]
def chk(n,r,ok=(200,201,204)):
    g=r[0] in ok;R.append(g);print(("OK   " if g else "FAIL ")+n,r[0],"" if g else str(r[1])[:220]);return r[1]
T={k:login(k+"@t.sn") for k in ["inf","gyn","adm","sup"]};T["sf"]=login("sf@t.sn","Nouveau-Mdp-2026-xyz!")
chk("register mot de passe faible (refus attendu)",call(None,"POST","/auth/register/",{"email":f"w{S}@t.sn","password":"123","first_name":"A","last_name":"B"}),ok=(400,))
print("   message:",call(None,"POST","/auth/register/",{"email":f"w{S}@t.sn","password":"123","first_name":"A","last_name":"B"})[1])
chk("register email invalide",call(None,"POST","/auth/register/",{"email":"nope","password":PW,"first_name":"A","last_name":"B"}),ok=(400,))
chk("register valide",call(None,"POST","/auth/register/",{"email":f"p{S}@t.sn","password":PW,"first_name":"Awa","last_name":"Ba","phone":"770000000"}))
chk("register doublon (refus)",call(None,"POST","/auth/register/",{"email":f"p{S}@t.sn","password":PW,"first_name":"Awa","last_name":"Ba"}),ok=(400,409))
pt=login(f"p{S}@t.sn")

pid=str(uuid.uuid4());chk("nouvelle patiente",call(T["sf"],"POST","/patients/",{"id":pid,"record_number":"L-"+S,"first_name":"Lina","last_name":"Sow","birth_date":None,"phone":"","locality":""}))
lc=chk("link-code sage-femme",call(T["sf"],"POST",f"/patients/{pid}/link-code/",{}));print("   clés:",list(lc))
chk("portal link",call(pt,"POST","/portal/link/",{"code":lc["code"]}))
chk("code réutilisé (refus)",call(pt,"POST","/portal/link/",{"code":lc["code"]}),ok=(400,404,409,403))
tl=chk("timeline reliée",call(pt,"GET","/portal/timeline/"));print("   forme:",type(tl).__name__,(list(tl)[:4] if isinstance(tl,dict) else tl[:1]))
chk("link-code déjà relié (refus)",call(T["sf"],"POST",f"/patients/{pid}/link-code/",{}),ok=(409,))
te=chk("tele create",call(T["sf"],"POST","/teleexpertise/requests/",{"id":str(uuid.uuid4()),"patient":pid,"mode":"teleexpertise","priority":"routine","reason":"Test v","question":"?","clinical_summary":{"notes":"m"}}))
chk("regenerate",call(T["sf"],"POST",f"/teleexpertise/requests/{te['id']}/regenerate-summary/",{}))
cur=chk("GET détail (version fraîche)",call(T["sf"],"GET",f"/teleexpertise/requests/{te['id']}/"));print("   version:",te["version"],"->",cur["version"])
chk("submit avec version fraîche",call(T["sf"],"POST",f"/teleexpertise/requests/{te['id']}/submit/",{"version":cur["version"],"summary_reviewed":True}))
print(f"{sum(R)}/{len(R)} OK")
