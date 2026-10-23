import json,time,pathlib,sys,torch
import comfy_kitchen.backends.triton.quantization as q
D=pathlib.Path(sys.argv[1]).resolve()
D.mkdir(parents=True,exist_ok=True)
results=[]
for m,n,k,channel in [(513,512,256,True),(513,512,256,False),(82079,28672,5376,True)]:
 torch.manual_seed(123)
 start=time.monotonic()
 x=torch.randn((m,k),device='cuda',dtype=torch.bfloat16)
 w=torch.randint(-127,128,(n,k),device='cuda',dtype=torch.int8)
 scale=torch.full((n,1) if channel else (1,),0.01,device='cuda',dtype=torch.float32)
 y=q.int8_linear(x,w,scale,out_dtype=torch.bfloat16)
 torch.cuda.synchronize()
 rows=sorted(set(i for i in [0,1,63,64,127,128,m-1,74897,74898,74899,74900] if i<m))
 ix=torch.tensor(rows,device='cuda');xx,ss=q.triton_quantize_rowwise(x[ix])
 acc=xx.float() @ w.float().T
 ref=(acc*ss.reshape(-1,1)*scale.reshape(1,-1)).to(torch.bfloat16)
 actual=y[ix]
 finite=all(bool(torch.isfinite(z).all()) for z in y.split(1024))
 diff=(actual.float()-ref.float()).abs();relative=float(torch.linalg.vector_norm(actual.float()-ref.float())/torch.linalg.vector_norm(ref.float()))
 result=dict(m=m,n=n,k=k,perChannel=channel,elements=m*n,finite=finite,maxAbs=float(diff.max()),relativeL2=relative,seconds=time.monotonic()-start)
 print(json.dumps(result),flush=True);results.append(result)
 assert finite and relative<0.005,result
 del x,w,scale,y,actual,ref,acc,xx,ss,diff
 torch.cuda.empty_cache()
(D/'int8-index-smoke-result.json').write_text(json.dumps({'success':True,'results':results},indent=2))
