# The media server's web client config.json without the players that load a script from another site: Google Cast's
# sender (chromecastPlayer, from www.gstatic.com) and YouTube's player (youtubePlayer, for trailers). Reads the image's
# own config.json on its input, writes the trimmed one on its output.   python3 web-config.py < config.json > out.json
import json, sys
OUTSIDE = {'chromecastPlayer/plugin', 'youtubePlayer/plugin'}
config = json.load(sys.stdin)
config['plugins'] = [p for p in config.get('plugins', []) if p not in OUTSIDE]
json.dump(config, sys.stdout, indent=2)
sys.stdout.write('\n')
