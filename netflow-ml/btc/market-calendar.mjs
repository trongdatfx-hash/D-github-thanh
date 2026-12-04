export const isUsMarketHoliday=()=>false;
export const isUsMarketTradingDay=day=>/^\d{4}-\d{2}-\d{2}$/.test(day??'');
export const eligibleMarketBar=bar=>Boolean(bar);
