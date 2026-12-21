"""Freesound survey without an API key: the public search pages (server-rendered) filtered by licence CC0 or Attribution.
  python freesound_survey.py     writes fs_survey.json in the current directory. Results still need a human to read each sound page for the licence."""
import re,urllib.request,urllib.parse,json,time,html
UA={'User-Agent':'Mozilla/5.0'}
qs=['choir sustained','choir ah','choir oo','soprano ah','alto voice sustained','contralto','tenor sustained note','bass singer low note','male choir ah','female choir ah','vocal long tone','singing vowel sustained','choir note C','a cappella','choral sample','opera soprano note','baritone sing note','gospel choir','vocal pad ah','men choir sustained']
lic={'CC0':'Creative Commons 0','CC-BY':'Attribution'}
res={}
for q in qs:
  for k,v in lic.items():
    u='https://freesound.org/search/?q=%s&f=%s&s=duration+desc'%(urllib.parse.quote_plus(q),urllib.parse.quote_plus('license:"%s"'%v))
    try: h=urllib.request.urlopen(urllib.request.Request(u,headers=UA),timeout=30).read().decode()
    except Exception as e: print('ERR',q,k,e); continue
    for m in re.finditer(r'data-sound-id="(\d+)"\s+data-username="([^"]*)".*?data-title="([^"]*)"\s+data-duration="([^"]*)"\s+data-samplerate="([^"]*)"',h,re.S):
      i=m.group(1); res.setdefault(i,dict(id=i,user=m.group(2),title=html.unescape(m.group(3)),dur=float(m.group(4)),sr=m.group(5),lic=k,q=[]))['q'].append(q)
    time.sleep(0.5)
json.dump(res,open('fs_survey.json','w'),indent=0)
print(len(res))
