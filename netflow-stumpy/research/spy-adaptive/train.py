"""Reproducible small MLP: train Apr-Aug, select epoch Sep, hold out Oct-Nov.
No neural libraries or external services required; numpy only.
"""
import json, pathlib, hashlib
import numpy as np
ROOT=pathlib.Path(__file__).resolve().parent
data=json.loads((ROOT/'dataset.json').read_text())
rows=data['rows']; experts=data['experts'];rng=np.random.default_rng(1729)
def timestamp(s):
 import datetime
 return int(datetime.datetime.fromisoformat(s).replace(tzinfo=datetime.timezone.utc).timestamp()*1000)
train_end=timestamp('2026-09-01');selection_end=timestamp('2026-10-01')
train=np.array([i for i,r in enumerate(rows) if r['fit'] and r['targetThrough']<train_end])
valid=np.array([i for i,r in enumerate(rows) if r['fit'] and r['t']>=train_end and r['targetThrough']<selection_end])
if len(train)<1000 or len(valid)<200:raise RuntimeError('Insufficient disjoint training/validation history')
X=np.array([r['x'] for r in rows],dtype=float);mu=X[train].mean(0);scale=np.maximum(X[train].std(0),.05);X=np.clip((X-mu)/scale,-5,5)
Y=np.array([[v if v is not None else 0 for v in r['experts']] for r in rows]);target=np.array([r['target'] or 0 for r in rows])
# Distill bounded filter experts using a 4-bar direction objective plus a
# penalty for opposite sign changes. This is not a P&L or execution model.
direction=np.sign(Y);flips=(direction*np.roll(direction,1,axis=0)<0).astype(float)
loss=(np.clip(Y,-1,1)-target[:,None])**2+.10*flips
soft=np.exp(-(loss-loss.min(1,keepdims=True))/.20);soft/=soft.sum(1,keepdims=True)
n=X.shape[1];h=16;k=len(experts)
params=[rng.normal(0,.12,(n,h)),np.zeros(h),rng.normal(0,.10,(h,k)),np.zeros(k)]
mom=[np.zeros_like(p) for p in params];vel=[np.zeros_like(p) for p in params]
def forward(x,p):
 hidden=np.tanh(x@p[0]+p[1]);logits=hidden@p[2]+p[3];e=np.exp(logits-logits.max(1,keepdims=True));return hidden,e/e.sum(1,keepdims=True)
def ce(indices):
 _,p=forward(X[indices],params);return float(-(soft[indices]*np.log(p+1e-12)).sum(1).mean())
best=None;best_score=float('inf');step=0;history=[]
for epoch in range(1,101):
 for idx in np.array_split(rng.permutation(train),max(1,len(train)//256)):
  hidden,p=forward(X[idx],params);dz=(p-soft[idx])/len(idx)
  dh=(dz@params[2].T)*(1-hidden**2)
  gradients=[X[idx].T@dh+1e-4*params[0],dh.sum(0),hidden.T@dz+1e-4*params[2],dz.sum(0)]
  step+=1
  for j,g in enumerate(gradients):
   mom[j]=.9*mom[j]+.1*g;vel[j]=.999*vel[j]+.001*g*g
   params[j]-=.002*(mom[j]/(1-.9**step))/(np.sqrt(vel[j]/(1-.999**step))+1e-8)
 if epoch%5==0:
  score=ce(valid);history.append({'epoch':epoch,'trainCE':ce(train),'validationCE':score})
  if score<best_score:best_score=score;best=([p.copy() for p in params],epoch)
params,epoch=best
model={'version':data['version'],'features':data['features'],'mean':mu.tolist(),'scale':scale.tolist(),
 'w1':params[0].tolist(),'b1':params[1].tolist(),'w2':params[2].tolist(),'b2':params[3].tolist(),
 'trainThrough':train_end-1,'selectionThrough':selection_end-1,'trainedAt':'2026-11-29',
 'training':{'seed':1729,'trainSamples':len(train),'validationSamples':len(valid),'selectedEpoch':epoch,
  'horizonBars':4,'labelAtrThreshold':.5,'method':'soft-label expert distillation; tanh MLP 21-16-9',
  'inputs':'SPY OHLCV, taker quote flow, QQQ quote flow; OI excluded (no aligned archive)',
  'liveValidated':False,'profitabilityValidated':False}}
output=ROOT.parent.parent/'spy-adaptive-model.mjs'
output.write_text('// Trained offline; fixed weights. See research/spy-adaptive/README.md.\nexport const SPY_ADAPTIVE_MODEL='+json.dumps(model,separators=(',',':'),allow_nan=False)+';\n',encoding='utf-8')
(ROOT/'training-summary.json').write_text(json.dumps({'model':model['training'],'history':history,'datasetSha256':hashlib.sha256((ROOT/'dataset.json').read_bytes()).hexdigest()},indent=2))
print(json.dumps(model['training']))
