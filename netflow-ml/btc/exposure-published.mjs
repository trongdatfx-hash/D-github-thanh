// Read one published snapshot, with a fresh URL and an independent timeout per host.
export async function fetchPublishedExposure(filename,validate,fetcher=fetch){
  const stamp=Date.now();
  const urls=[
    ['https://api.github.com/repos/trongdatfx-hash/D-github-thanh/contents/netflow-ml/btc/data/'+filename+'?ref=main&t='+stamp,4000],
    ['https://raw.githubusercontent.com/trongdatfx-hash/D-github-thanh/main/netflow-ml/btc/data/'+filename+'?t='+stamp,5000],
    [new URL('./data/'+filename,import.meta.url).href+'?t='+stamp,4000]
  ];
  for(const [url,timeout] of urls){
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeout);
    try{
      const response=await fetcher(url,{cache:'no-store',signal:controller.signal,headers:{Accept:'application/vnd.github.raw+json'}});
      if(!response.ok)throw Error('Snapshot HTTP '+response.status);
      let body=await response.json();
      if(typeof body?.content==='string')body=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(body.content.replace(/\s/g,'')),c=>c.charCodeAt(0))));
      return validate(body);
    }catch{}finally{clearTimeout(timer);}
  }
  throw Error('Không tải được bản chung; đang giữ dữ liệu trên thiết bị.');
}
