# The demo's first start, through the media server's own API: its setup wizard (the admin's password from the
# environment, never printed), remote access off, the server's name, the plugin repository emptied, then both libraries
# with every metadata downloader off and only the image fetchers that read the media itself, added without a scan, and
# one scan of both, waited for. (Adding a library while another one's scan runs skips its own scan: one scan, at the
# end.) Prints only what it did.   JELLYFIN_ADMIN_PASSWORD=… python3 setup-demo.py <address> <server name>
import json, os, sys, time, urllib.request, urllib.error
BASE, NAME = sys.argv[1].rstrip('/'), sys.argv[2]
USER, PW = os.environ.get('JELLYFIN_ADMIN_USER', 'webship-admin'), os.environ['JELLYFIN_ADMIN_PASSWORD']
CLIENT = 'MediaBrowser Client="webship-js", Device="demo", DeviceId="jellyfin-steps-demo", Version="2.0.0"'
def call(method, path, body=None, token=None):
    h = {'Content-Type': 'application/json', 'Authorization': CLIENT + (f', Token="{token}"' if token else '')}
    r = urllib.request.Request(BASE + path, method=method, data=json.dumps(body).encode() if body is not None else None, headers=h)
    try:
        with urllib.request.urlopen(r, timeout=60) as a:
            t = a.read(); return a.status, (json.loads(t) if t[:1] in (b'{', b'[') else None)
    except urllib.error.HTTPError as e:
        sys.exit(f'The media server refused {method} {path.split("?")[0]}: {e.code}')
NONE = {'MetadataFetchers': [], 'MetadataFetcherOrder': []}
def kind(t, images): return {'Type': t, **NONE, 'ImageFetchers': images, 'ImageFetcherOrder': images}
LIBRARIES = [
    ('Movies', 'movies', '/media/Movies', [kind('Movie', ['Embedded Image Extractor', 'Screen Grabber'])]),
    ('Music', 'music', '/media/Music', [kind('MusicArtist', []), kind('MusicAlbum', []), kind('Audio', ['Image Extractor']), kind('MusicVideo', ['Embedded Image Extractor', 'Screen Grabber'])]),
]
info = json.load(urllib.request.urlopen(BASE + '/System/Info/Public', timeout=10))
if not info.get('StartupWizardCompleted'):
    call('POST', '/Startup/Configuration', {'UICulture': 'en-US', 'MetadataCountryCode': 'US', 'PreferredMetadataLanguage': 'en'})
    call('GET', '/Startup/User')
    call('POST', '/Startup/User', {'Name': USER, 'Password': PW})
    call('POST', '/Startup/RemoteAccess', {'EnableRemoteAccess': False, 'EnableAutomaticPortMapping': False})
    call('POST', '/Startup/Complete')
    print('setup wizard: done, remote access off')
token = call('POST', '/Users/AuthenticateByName', {'Username': USER, 'Pw': PW})[1]['AccessToken']
conf = call('GET', '/System/Configuration', token=token)[1]
conf['ServerName'] = NAME
call('POST', '/System/Configuration', conf, token)
call('POST', '/Repositories', [], token)
print(f'server name: {NAME}; plugin repositories: none')
# The scheduled tasks that would ask the internet (plugin updates, upcoming episodes from TheMovieDb) never run.
for t in call('GET', '/ScheduledTasks?isHidden=false', token=token)[1]:
    if t.get('Key') in ('PluginUpdates', 'TmdbRefreshUpcomingEpisodes') and t.get('Triggers'):
        call('POST', f"/ScheduledTasks/{t['Id']}/Triggers", [], token)
        print(f"scheduled task {t['Name']}: no trigger")
have = [f['Name'] for f in call('GET', '/Library/VirtualFolders', token=token)[1]]
for name, ctype, path, types in LIBRARIES:
    if name in have: continue
    opts = {'EnableRealtimeMonitor': False, 'EnableLUFSScan': False, 'MetadataSavers': [], 'TypeOptions': types, 'PathInfos': [{'Path': path}]}
    call('POST', f'/Library/VirtualFolders?name={name}&collectionType={ctype}&refreshLibrary=false', {'LibraryOptions': opts}, token)
    print(f'library {name}: added, no metadata from the internet')
call('POST', '/Library/Refresh', token=token)
end, seen = time.time() + 300, False
while time.time() < end:
    time.sleep(2)
    scan = [t for t in call('GET', '/ScheduledTasks?isHidden=false', token=token)[1] if t.get('Key') == 'RefreshLibrary']
    running = bool(scan) and scan[0].get('State') != 'Idle'
    seen = seen or running
    if not running and (seen or time.time() > end - 290):
        break
items = call('GET', '/Items?Recursive=true&IncludeItemTypes=Movie,Audio', token=token)[1]
print('scanned:', items['TotalRecordCount'], 'items:', ', '.join(sorted(i['Name'] for i in items['Items'])))
call('POST', '/Sessions/Logout', token=token)
