import {readOkxHistory} from './data.mjs?v=20261205-btc-fast1';
export async function chartHistoryFallback({interval,days,now=Date.now()}){const s=readOkxHistory(interval,days,now);if(!s)throw Error('Chưa có lịch sử OKX đã lưu');return {...s,historical:true};}


