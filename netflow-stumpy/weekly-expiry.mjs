import {isUsMarketTradingDay} from './market-calendar.mjs';

// Select an expiry at least two calendar days away. Good Friday expires on
// the previous open session; if that is too near, roll to the next week.
export function weeklyExpiry(sessionDay) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(sessionDay)) throw Error('Invalid New York session date');
  const start=Date.parse(sessionDay+'T12:00:00Z');
  if (!Number.isFinite(start)) throw Error('Invalid New York session date');
  for (let week=0;week<3;week++){
    const friday=new Date(start+((5-new Date(start).getUTCDay()+7)%7+week*7)*86400000);
    for(let offset=0;offset<=3;offset++){
      const expiry=new Date(friday.getTime()-offset*86400000);
      const day=expiry.toISOString().slice(0,10);
      if(expiry.getTime()-start>=2*86400000&&isUsMarketTradingDay(day))return day;
    }
  }
  throw Error('No eligible weekly expiry');
}
