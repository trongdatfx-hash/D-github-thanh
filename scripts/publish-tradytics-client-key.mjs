import {mkdir,writeFile} from 'node:fs/promises';
export async function publishPublicTradyticsKey({env=process.env,destination=new URL('../netflow-stumpy/data/tradytics-public-config.json',import.meta.url)}={}){
  // Explicit user authorization: publish this free Tradytics key for browser-direct calls.
  const apiKey=env.TRADYTICS_API_KEY?.trim();
  if(!apiKey||apiKey.length<8)throw Error('Missing Tradytics key; public configuration was not changed.');
  await mkdir(new URL('.',destination),{recursive:true});
  await writeFile(destination,JSON.stringify({version:1,apiKey},null,2)+'\n');
}
if(process.argv[1]&&import.meta.url===(await import('node:url')).pathToFileURL(process.argv[1]).href){
  publishPublicTradyticsKey().catch(()=>{console.error('Could not publish the authorized Tradytics client configuration.');process.exitCode=1;});
}
