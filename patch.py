import shutil, pathlib
main = pathlib.Path('android/app/src/main')
for f in ('MainActivity.java', 'KeepAliveService.java'):
    shutil.copy('native/' + f, main / 'java/com/nova/afk' / f)
m = main / 'AndroidManifest.xml'
s = m.read_text()
perms = ''.join(f'<uses-permission android:name="android.permission.{p}" />\n' for p in
    ('FOREGROUND_SERVICE', 'FOREGROUND_SERVICE_SPECIAL_USE', 'POST_NOTIFICATIONS', 'WAKE_LOCK'))
svc = ('<service android:name=".KeepAliveService" android:exported="false" android:foregroundServiceType="specialUse">'
       '<property android:name="android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE" android:value="game connection" /></service>\n')
s = s.replace('<application', perms + '<application', 1).replace('</application>', svc + '</application>')
m.write_text(s)
