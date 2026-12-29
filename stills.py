from lib import *
def floor(z):
    o=mesh('fl',[(-40,-40,z),(40,-40,z),(40,40,z),(-40,40,z)],[(0,1,2,3)],mat('f',lin('#FFFFFF'),.9),False); o.is_shadow_catcher=True; return o
def lineup(path,res,mob=False,samples=90):
    s=reset(res,samples); s.cycles.adaptive_threshold=.01; world(); skydome('#FFFFFF','#BCD6FF','#3F82EE',.42); light((-6,-6,9),4,300); light((1,-14,4),9,120,vis=False); light((8,-1,3),2,110,'#DCE8FF',sy=6)
    P=dict(golf=(-4.0,.4,1.75),hear=(-1.35,.2,1.5),bub=(1.45,-.3,1.5),sun=(4.05,.2,1.12)) if not mob else dict(golf=(-1.35,0,1.72),hear=(-1.1,.2,4.65),bub=(1.45,-.1,3.95),sun=(1.35,-.1,1.12))
    r=hearing(); bpy.data.materials['pearl'].node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value=lin('#D3DBE8'); r.location=P['hear']; r.rotation_euler=(0,math.radians(-3),math.radians(-22)); r.scale=(.92,)*3
    b=golf(mat('ball',lin('#CBD4E2'),.24,Coat_Weight=.8,Coat_Roughness=.06)); t=tee(mat('tee',BLUE,.3,Coat_Weight=.4)); b.rotation_euler=(.3,-.2,.6)
    for o in (b,t): o.location=P['golf']; o.scale=(.95,)*3
    m,mp=film(strength=2); x,y,z=P['bub']; bubble(m,.92,(x,y,z)); bubble(m,.2,(x+.95,y+.2,z+.95)); bubble(m,.12,(x-.75,y-.3,z+1.15)); window((x-3.6,y-4.5,z+3.6),2.8,12,(x,y,z))
    g=mat('gold',GOLD,.3,Coat_Weight=.4); bl=mat('b',BLUE,.28,Coat_Weight=.4); q=bpy.data.objects.new('q',None); bpy.context.collection.objects.link(q); q.location=P['sun']; q.rotation_euler=(math.radians(9),math.radians(-7),0); q.scale=(1.1,)*3
    for o in (slab(-.1,1,g),slab(-.49,-.235,bl),slab(-1,-.627,bl)): o.parent=q
    if mob: cam((0,-22,3.2),(0.05,0,3.0),90)
    else: cam((0,-22,2.6),(0.05,0,1.45),76)
    floor(0); go(path)
def sea(path,res,mob=False,samples=48,sunz=.35):
    s=reset(res,samples,False); world(); skydome('#3F97FF','#FFFFFF','#CFE2FF',1.0)
    bpy.ops.mesh.primitive_plane_add(size=1); o=bpy.context.object; md=o.modifiers.new('o','OCEAN'); md.geometry_mode='GENERATE'; md.repeat_x=9; md.repeat_y=9; md.resolution=11; md.viewport_resolution=11; md.spatial_size=36; md.size=1; md.wave_scale=.34; md.wind_velocity=5; md.choppiness=.9; md.wave_scale_min=.03; md.random_seed=4; md.time=2
    o.location=(-162,-10,0); w=mat('w',lin('#0050AE'),.05,Specular_IOR_Level=.4); o.data.materials.append(w); o.data.shade_smooth()
    g=mat('gold',GOLD,.35,Coat_Weight=.4); p=g.node_tree.nodes['Principled BSDF']; p.inputs['Emission Color'].default_value=GOLD; p.inputs['Emission Strength'].default_value=.55
    R=10; b=slab(-1,1,g); b.scale=(R,)*3; b.location=(0,78,R*sunz); light((-20,20,40),16,16000,target=(0,78,5)); light((0,-20,14),14,2600,target=(0,40,0),vis=False)
    c=cam((0,-1,3.1),(0,60,13.2 if not mob else 17),40); go(path)
if __name__=='__main__':
    k=sys.argv[1]
    if k=='test': lineup('/home/claude/n/l1.png',(1200,560),samples=24); lineup('/home/claude/n/l2.png',(560,640),True,samples=24); sea('/home/claude/n/s1.png',(1000,560),samples=16)
    else:
        
        if k=='A': sea('/home/claude/n/sea.png',(2000,1200)); lineup('/home/claude/n/lineup.png',(2000,934))
        else: sea('/home/claude/n/sea.png',(2000,1200)); lineup('/home/claude/n/lineup.png',(2000,934)); lineup('/home/claude/n/lineup-m.png',(980,1120),True); sea('/home/claude/n/sea-m.png',(1000,1700),True)
