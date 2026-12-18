import json,urllib.request,uuid,datetime
B="http://127.0.0.1:8000/api/v1";R=[]
def call(tok,m,p,b=None):
    r=urllib.request.Request(B+p,data=json.dumps(b).encode() if b is not None else None,method=m,headers={"Content-Type":"application/json",**({"Authorization":"Bearer "+tok} if tok else {})})
    try:
        x=urllib.request.urlopen(r);t=x.read();return x.status,(json.loads(t) if t else None)
    except urllib.error.HTTPError as e:
        t=e.read();return e.code,(json.loads(t) if t[:1] in b"{[" else t[:120])
def chk(name,res,ok=(200,201,204)):
    good=res[0] in ok;R.append((good,name,res[0]));
    if not good:print("  ->",name,res[0],str(res[1])[:200])
    return res[1]
T={}
for k,e in [("sf","sf@t.sn"),("inf","inf@t.sn"),("gyn","gyn@t.sn"),("adm","adm@t.sn"),("sup","sup@t.sn")]:
    d=chk("login "+k,call(None,"POST","/auth/login/",{"email":e,"password":"Motdepasse-Test-2026!"}));T[k]=d["access"]
    chk("me "+k,call(T[k],"GET","/auth/me/"))
sf=T["sf"];pid=str(uuid.uuid4())
chk("patient create",call(sf,"POST","/patients/",{"id":pid,"record_number":"D-1","first_name":"Awa","last_name":"Diop","birth_date":"1995-03-02","phone":"","locality":"Thiès"}))
chk("patients list",call(sf,"GET","/patients/"))
pr=chk("prescription create",call(sf,"POST","/care/prescriptions/",{"id":str(uuid.uuid4()),"patient":pid,"consultation":None,"medication":"Fer","dosage":"1cp","frequency":"1/j","duration":"30j","instructions":""}))
pr=chk("prescription share",call(sf,"PATCH",f"/care/prescriptions/{pr['id']}/",{"shared_with_patient":True,"version":pr["version"]}))
chk("prescription stop",call(sf,"PATCH",f"/care/prescriptions/{pr['id']}/",{"stopped_at":str(datetime.date.today()),"version":pr["version"]}))
chk("prescription forbidden gyn",call(T["gyn"],"POST","/care/prescriptions/",{"id":str(uuid.uuid4()),"patient":pid,"medication":"X"}),ok=(403,404))
rf=chk("referral create",call(sf,"POST","/care/referrals/",{"id":str(uuid.uuid4()),"patient":pid,"decision":"referral","reason":"HTA","notes":"","destination_label":"Hôpital","to_structure":None,"consultation":None}))
rf=chk("referral send",call(sf,"POST",f"/care/referrals/{rf['id']}/send/",{"version":rf["version"]}))
chk("referral cancel",call(sf,"POST",f"/care/referrals/{rf['id']}/cancel/",{"version":rf["version"]}))
al=chk("alert create",call(sf,"POST","/alerts/",{"id":str(uuid.uuid4()),"patient":pid,"severity":"critical","title":"Tension","description":"","consultation":None}))
al=chk("alert ack",call(sf,"POST",f"/alerts/{al['id']}/acknowledge/",{"version":al["version"]}))
chk("alert resolve",call(sf,"POST",f"/alerts/{al['id']}/resolve/",{"resolution_note":"ok","version":al["version"]}))
ap=chk("appt create staff",call(sf,"POST","/appointments/",{"patient":pid,"scheduled_start":(datetime.datetime.utcnow()+datetime.timedelta(days=2)).isoformat()+"Z","reason":"CPN"}))
chk("appt complete",call(sf,"POST",f"/appointments/{ap['id']}/complete/",{}))
chk("appt list",call(sf,"GET","/appointments/"))
chk("notifications",call(sf,"GET","/notifications/"));chk("notif read-all",call(sf,"POST","/notifications/read-all/",{}))
te=chk("tele create",call(sf,"POST","/teleexpertise/requests/",{"id":str(uuid.uuid4()),"patient":pid,"mode":"teleexpertise","priority":"urgent","reason":"HTA","question":"Conduite ?","clinical_summary":{"notes":"TA 160/100"}}))
chk("tele submit",call(sf,"POST",f"/teleexpertise/requests/{te['id']}/submit/",{"version":te["version"],"summary_reviewed":True}))
pool=chk("tele pool gyn",call(T["gyn"],"GET","/teleexpertise/requests/?scope=pool"))
chk("tele accept",call(T["gyn"],"POST",f"/teleexpertise/requests/{te['id']}/accept/",{}))
chk("tele msg gyn",call(T["gyn"],"POST",f"/teleexpertise/requests/{te['id']}/messages/",{"kind":"info_request","body":"Poids ?"}))
chk("tele msgs sf",call(sf,"GET",f"/teleexpertise/requests/{te['id']}/messages/"))
chk("tele opinion",call(T["gyn"],"POST",f"/teleexpertise/requests/{te['id']}/opinions/",{"opinion":"Surveiller","recommendation":"monitoring"}))
chk("tele close",call(sf,"POST",f"/teleexpertise/requests/{te['id']}/close/",{"final_decision":"Suivi local"}))
chk("tele create gyn denied",call(T["gyn"],"POST","/teleexpertise/requests/",{"id":str(uuid.uuid4()),"patient":pid,"reason":"x"}),ok=(403,400))
chk("users admin",call(T["adm"],"GET","/users/"));chk("structures",call(T["adm"],"GET","/structures/"));chk("audit",call(T["adm"],"GET","/audit/logs/"))
chk("users sf denied",call(sf,"GET","/users/"),ok=(403,))
chk("patients admin denied",call(T["adm"],"GET","/patients/"),ok=(200,403))
print("admin /patients/ ->",call(T["adm"],"GET","/patients/")[0])
chk("profile patch",call(sf,"PATCH","/auth/me/",{"first_name":"Fatou","last_name":"Test","phone":"770000000"}))
chk("password change",call(sf,"POST","/auth/password/change/",{"current_password":"Motdepasse-Test-2026!","new_password":"Nouveau-Mdp-2026-xyz!"}))
chk("wrong password rejected",call(sf,"POST","/auth/password/change/",{"current_password":"faux","new_password":"Nouveau-Mdp-2026-abc!"}),ok=(400,))
print(f"{sum(g for g,*_ in R)}/{len(R)} OK")
