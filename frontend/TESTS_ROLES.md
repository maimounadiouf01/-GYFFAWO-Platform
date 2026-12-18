# Résultats des tests API V5.1 (backend local de test, comptes fictifs)
Les échecs « link » ci-dessous viennent d'un dossier déjà relié lors d'un test précédent (jeu de données), rejoués avec succès dans tests_api_v51.py.

```
OK   register mot de passe faible (refus attendu) 400 
   message: {'code': 'validation_error', 'detail': 'Données invalides.', 'errors': {'password': ['Ce mot de passe est trop court. Il doit contenir au minimum 10 caractères.', 'Ce mot de passe est trop courant.', 'Ce mot de passe est entièrement numérique.']}}
OK   register email invalide 400 
OK   register valide 201 
OK   register doublon (refus) 400 
OK   timeline patiente non reliée 409 
FAIL link-code sage-femme 409 {'code': 'invalid_state', 'detail': 'Ce dossier est déjà relié à un compte patiente.'}
   clés: ['code', 'detail']
OK   link-code patiente (refus) 403 
OK   link-code admin (refus) 403 
FAIL portal link 400 {'code': 'validation_error', 'detail': 'Données invalides.', 'errors': {'code': ['Code invalide ou expiré.']}}
OK   portal link code réutilisé (refus) 400 
FAIL timeline patiente reliée 409 {'code': 'record_not_linked', 'detail': "Aucun dossier médical n'est encore relié à votre compte."}
   forme: dict ['code', 'detail']
OK   timeline staff (refus) 403 
OK   tele create 201 
OK   regenerate-summary demandeur 200 
   résumé: {'format': 'gyffawo.clinical_summary.v1', 'generated_at': '2026-12-18T11:28:19.686Z', 'patient': {'record_number': 'D-1', 'age_years': 31}, 
OK   regenerate-summary gyn (refus) 404 
OK   attach document 200 
   attachments: ['3f9f6e62-4ddb-4d8f-b018-bf3d2c6dbc0f']
OK   attach inexistant (refus) 400 
OK   attach gyn (refus) 404 
FAIL submit 409 {'code': 'conflict', 'detail': 'La ressource a été modifiée entre-temps.', 'current': {'version': 2}}
FAIL regenerate après soumission (refus ?) 500 {'code': 'server_error', 'detail': 'Erreur interne du serveur.'}
appointments page1: 200 2 True

MATRICE GET (code HTTP)
endpoint                        patient sage_fe infirmi gynecol admin   super_a
/dashboard/stats/               403     200     200     403     200     200    
/patients/                      403     200     200     200     403     200    
/appointments/                  200     200     200     403     403     403    
/notifications/                 200     200     200     200     200     200    
/teleexpertise/requests/        403     200     200     200     403     403    
/documents/                     403     200     200     200     403     200    
/structures/                    200     200     200     200     200     200    
/users/                         403     403     403     403     200     200    
/audit/logs/                    403     403     403     403     200     200    
/patients/emergency-access/     403     403     403     403     403     200    
/portal/record/                 409     403     403     403     403     403    
/care/prescriptions/            403     200     200     200     403     200    
/alerts/                        403     200     200     200     403     200    

15/20 OK

```
