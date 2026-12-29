import base64,json,os,shutil
out='site/f'; coarse=[35]+[i for i in range(0,36,3)]
for sz,pre in (('d',''),('m','m/')):
    for k in ('golf','hear','bub','sun'):
        for part,ids in (('a',coarse),('b',[i for i in range(36) if i not in coarse])):
            rows=[[i,base64.b64encode(open(f'{out}/{pre}{k}-{i:02d}.webp','rb').read()).decode()] for i in ids]
            open(f'{out}/{k}-{sz}-{part}.json','w').write('[\n'+',\n'.join(json.dumps(r) for r in rows)+'\n]')
os.makedirs('pub/f',exist_ok=True)
for r,d,fs in os.walk('site'):
    for f in fs:
        p=os.path.join(r,f); q=p.replace('site','pub',1)
        if f[-8:-5].startswith('-') and f.endswith('.webp') and f[-7:-5].isdigit(): continue
        os.makedirs(os.path.dirname(q),exist_ok=True); shutil.copy(p,q)
