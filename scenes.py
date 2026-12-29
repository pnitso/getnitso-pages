from lib import *
N=36
ease=lambda x:(lambda t:t*t*(3-2*t))(min(1,max(0,x)))
def golfs(res=1000):
    reset((res,res),36); world('#CFE0FF',.5); studio(1.1,260); b=golf(mat('ball',lin('#F1F4F9'),.24,Coat_Weight=.8,Coat_Roughness=.06)); t=tee(mat('tee',BLUE,.3,Coat_Weight=.4)); c=cam((0,-9,.3),(0,0,-.6),74)
    def f(u): b.rotation_euler=(math.radians(18),math.radians(-20*u),math.radians(20+75*u)); b.location.z=.02+.42*ease((u-.72)/.28); t.location.z=.02
    return f
def hears(res=1000):
    reset((res,res),36); world('#CFE0FF',.5); studio(1,270); r=hearing(); cam((0,-9,.6),(0.12,0,.06),80)
    def f(u): r.rotation_euler=(math.radians(-4+8*u),math.radians(-8+10*u),math.radians(-62+88*u))
    return f
def bubs(res=1000):
    reset((res,res),36); world(); skydome('#FFFFFF','#8CC0FF','#1450BF',.95); m,mp=film(strength=1.4); B=[bubble(m,1,(0,0,0)),bubble(m,.3,(1.12,.3,.82)),bubble(m,.17,(-1.12,-.2,.95)),bubble(m,.11,(1.22,-.3,-.72)),bubble(m,.22,(-1.1,.3,-.9))]
    window((-3.4,-3.6,3.2),2.8,14); window((4,1.5,-2),2,7); light((0,-6,-5),4,20,'#7FB2FF'); cam((0,-8.6,.2),(0,0,0),78)
    P=[tuple(b.location) for b in B]
    def f(u):
        for i,(b,p) in enumerate(zip(B,P)):
            k=1+i*.35; b.location=(p[0]+.05*math.sin(u*4+i),p[1],p[2]+(0 if i==0 else (u-.5)*.42*k)); b.scale=(1+.018*math.sin(u*9+i),1,1-.018*math.sin(u*9+i))
        mp.inputs['Rotation'].default_value=(u*.5,0,u*1.3); mp.inputs['Location'].default_value=(0,0,u*.5)
    return f
def suns(res=1000):
    reset((res,res),36); world('#E3EDFF',.7); studio(1,330); g=mat('gold',GOLD,.3,Coat_Weight=.4); b=mat('b',GOLD,.28,Coat_Weight=.4)
    cam((0,-9,0),(0,0,0),80); r=bpy.data.objects.new('r',None); bpy.context.collection.objects.link(r); st={'o':[]}
    def f(u):
        for o in st['o']: bpy.data.objects.remove(o)
        k=ease((u-.1)/.45); over=math.sin(math.pi*ease((u-.12)/.8))*.2; q=ease((u-.08)/.3)
        if k<.01: L=[slab(-1,1,g)]; Z=[0]
        else:
            bv=.004+.02*k; h=.0675*k+.004*(1-k); h2=.0685*k+.004*(1-k)
            L=[slab(-.1675+h,1,g,bv),slab(-.5585+h2,-.1675-h,b,bv),slab(-1,-.5585-h2,b,bv)]; Z=[over*.7,-over*.5,-over*1.5]
        for o,z in zip(L,Z): o.parent=r; o.location.z=z
        st['o']=L
        p=b.node_tree.nodes['Principled BSDF']; p.inputs['Base Color'].default_value=tuple((GOLD[i]*(1-2*q)+.9*2*q) if q<.5 else (.9*(2-2*q)+BLUE[i]*(2*q-1)) for i in range(3))+(1,)
        r.rotation_euler=(math.radians(28*(1-ease((u-.5)/.5))),math.radians(-16*(1-ease((u-.45)/.5))),0)
    return f
S=dict(golf=golfs,hear=hears,bub=bubs,sun=suns)
if __name__=='__main__':
    import os
    if sys.argv[1]=='test':
        for k,fn in S.items():
            f=fn(560)
            for u in (0,.5,1): f(u); go(f'/home/claude/n/x_{k}_{int(u*2)}.png')
    else:
        for k in sys.argv[2:]:
            f=S[k](1000); os.makedirs('/home/claude/n/fr/'+k,exist_ok=True)
            for i in range(N):
                p=f'/home/claude/n/fr/{k}/{i:02d}.png'
                if not os.path.exists(p): f(i/(N-1)); go(p)
