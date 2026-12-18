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
pid=call(T["sf"],"GET","/patients/")[1]["results"][0]["id"]
chk("timeline patiente non reliée",call(pt,"GET","/portal/timeline/"),ok=(409,))
lc=chk("link-code sage-femme",call(T["sf"],"POST",f"/patients/{pid}/link-code/",{}));print("   clés:",list(lc))
chk("link-code patiente (refus)",call(pt,"POST",f"/patients/{pid}/link-code/",{}),ok=(403,404))
chk("link-code admin (refus)",call(T["adm"],"POST",f"/patients/{pid}/link-code/",{}),ok=(403,404))
chk("portal link",call(pt,"POST","/portal/link/",{"code":lc["code"]}))
chk("portal link code réutilisé (refus)",call(pt,"POST","/portal/link/",{"code":lc["code"]}),ok=(400,404,409,403))
tl=chk("timeline patiente reliée",call(pt,"GET","/portal/timeline/"));print("   forme:",type(tl).__name__,(list(tl)[:3] if isinstance(tl,dict) else (tl[0] if tl else "vide")))
chk("timeline staff (refus)",call(T["sf"],"GET","/portal/timeline/"),ok=(403,))
# téléexpertise : résumé + pièces jointes
te=chk("tele create",call(T["sf"],"POST","/teleexpertise/requests/",{"id":str(uuid.uuid4()),"patient":pid,"mode":"teleexpertise","priority":"routine","reason":"Test PJ","question":"?","clinical_summary":{"notes":"manuel"}}))
rs=chk("regenerate-summary demandeur",call(T["sf"],"POST",f"/teleexpertise/requests/{te['id']}/regenerate-summary/",{}));print("   résumé:",str(rs.get("clinical_summary"))[:140] if isinstance(rs,dict) else rs)
chk("regenerate-summary gyn (refus)",call(T["gyn"],"POST",f"/teleexpertise/requests/{te['id']}/regenerate-summary/",{}),ok=(403,404))
docs=call(T["sf"],"GET",f"/documents/?patient={pid}")[1]["results"]
if docs:
    a=chk("attach document",call(T["sf"],"POST",f"/teleexpertise/requests/{te['id']}/attachments/",{"document":docs[0]["id"]}));print("   attachments:",a.get("attachments"))
    chk("attach inexistant (refus)",call(T["sf"],"POST",f"/teleexpertise/requests/{te['id']}/attachments/",{"document":str(uuid.uuid4())}),ok=(400,))
else:print("   (aucun document de test)")
chk("attach gyn (refus)",call(T["gyn"],"POST",f"/teleexpertise/requests/{te['id']}/attachments/",{"document":str(uuid.uuid4())}),ok=(400,403,404))
chk("submit",call(T["sf"],"POST",f"/teleexpertise/requests/{te['id']}/submit/",{"version":te["version"],"summary_reviewed":True}))
chk("regenerate après soumission (refus ?)",call(T["sf"],"POST",f"/teleexpertise/requests/{te['id']}/regenerate-summary/",{}),ok=(400,403,409))
ap=call(T["sf"],"GET","/appointments/?page=1");print("appointments page1:",ap[0],ap[1].get("count"),"next" in ap[1])
# matrice des droits
roles={"patiente":pt,"sage_femme":T["sf"],"infirmier":T["inf"],"gynecologue":T["gyn"],"admin":T["adm"],"super_admin":T["sup"]}
eps=["/dashboard/stats/","/patients/","/appointments/","/notifications/","/teleexpertise/requests/","/documents/","/structures/","/users/","/audit/logs/","/patients/emergency-access/","/portal/record/","/care/prescriptions/","/alerts/"]
print("\nMATRICE GET (code HTTP)\n"+"endpoint".ljust(32)+" ".join(r[:7].ljust(7) for r in roles))
for e in eps:print(e.ljust(32)+" ".join(str(call(t,"GET",e)[0]).ljust(7) for t in roles.values()))
print(f"\n{sum(R)}/{len(R)} OK")
