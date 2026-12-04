// Binance Stock Options API currently exposes reference data, not OI/Greeks.
export function mountGex({chart,price,context}){
 const label=document.createElement('label'),toggle=document.createElement('input');
 toggle.type='checkbox';toggle.id='gex-spectrum-toggle';toggle.disabled=true;toggle.checked=false;
 label.append(toggle,'GEX / DEX SPY · chưa có API đủ dữ liệu');
 document.getElementById('cvd-spectrum-toggle').closest('label').after(label);
 const panel=document.createElement('details');panel.id='gex-settings';
 const summary=document.createElement('summary');summary.textContent='GEX / DEX SPY · chưa có dữ liệu Binance';
 const body=document.createElement('div');body.style.cssText='position:fixed;right:8px;top:65px;z-index:210;max-width:360px;padding:12px;background:#101e30;border:1px solid #496178;border-radius:8px;color:#e2e8f0;white-space:normal;font:12px/1.6 system-ui';
 const status=document.createElement('p');status.id='spy-options-status';status.setAttribute('role','status');
 status.textContent='SPYUSDT Futures cung cấp nến, volume, OI và Order Book. API Binance Stock Options hiện chỉ có danh mục hợp đồng, chưa cung cấp chuỗi OI, giá quyền chọn, Greeks/IV để tính GEX/DEX. Phổ đang tắt vì thiếu dữ liệu đầu vào.';
 const link=document.createElement('a');link.href='https://developers.binance.com/en/docs/products/stock-options/introduction';link.target='_blank';link.rel='noopener';link.textContent='Tài liệu API Binance Stock Options';link.style.color='#6bd9ff';
 body.append(status,link);panel.append(summary,body);document.querySelector('.chart-actions').append(panel);
 const host=document.getElementById('chart');host.dataset.optionsAvailability='missing-binance-stock-options-greeks-oi';host.dataset.optionsSymbol='SPYUSDT';
 return {update(){},saveSetup(){return {source:'BINANCE_STOCK_OPTIONS',enabled:false,dexEnabled:false,lineEnabled:false,dexLineEnabled:false,availability:'missing-greeks-oi'};}};
}
