import {WLR_BAND_MODES} from './wlr-band-shape.mjs?v=20261129-band-shape1';
import {WLR_ANGLE_MODE} from './wlr-band-angle.mjs?v=20261220-wlr-renko48h';

const KEY='netflow:wlr-band-shape:v1';
const MODE_LABELS=[['original','Gốc'],['segments','Nối đoạn'],['zigzag','Zigzag'],[WLR_ANGLE_MODE,'Zigzag 3 đoạn · Renko']];

export function mountWlrBandShape({document,storage,onChange}){
  const label=document.createElement('label'),select=document.createElement('select');
  label.className='compact-control';
  select.id='wlr-band-shape';
  select.setAttribute('aria-label','Dạng biên WLR');
  for(const [value,text] of MODE_LABELS){
    const option=document.createElement('option');
    option.value=value;
    option.textContent=text;
    select.append(option);
  }
  select.value='segments';
  label.title='Chỉ đổi hình hai biên WLR. Zigzag 3 đoạn dùng Renko để lọc đường giữa WLR trong 48 giờ dữ liệu gần nhất. Mỗi cụm có tối đa ba đoạn ở góc 0° và ±45°. Nét liền đã xác nhận hướng, nét đứt đang hình thành. Đường giữa và tín hiệu giữ công thức gốc.';
  label.append('Biên WLR: ',select);

  const referenceLabel=document.createElement('label'),reference=document.createElement('input');
  reference.id='wlr-angle-reference';
  reference.type='checkbox';
  reference.checked=true;
  referenceLabel.title='Hiện biên WLR gốc để đối chiếu giá. Các đoạn Renko 45° minh họa hướng và thay đổi vị trí theo độ zoom.';
  referenceLabel.append(reference,'Biên gốc mờ');
  document.getElementById('price-bands').closest('label').after(label,referenceLabel);

  function sync(){
    referenceLabel.hidden=select.value!==WLR_ANGLE_MODE;
    reference.disabled=referenceLabel.hidden;
    if(referenceLabel.style)referenceLabel.style.display=referenceLabel.hidden?'none':'';
  }
  function change(){
    sync();
    try{storage?.setItem(KEY,JSON.stringify({mode:select.value,reference:reference.checked,savedAt:Date.now()}));}
    catch{label.title+=' Không ghi được lựa chọn vào bộ nhớ trình duyệt.';}
    onChange();
  }
  select.onchange=reference.onchange=change;
  sync();

  return {select,restore(saved){
    try{
      const preference=JSON.parse(storage?.getItem(KEY)||'null');
      if(preference&&(!saved?.savedAt||preference.savedAt>=saved.savedAt)){
        if(WLR_BAND_MODES.includes(preference.mode)||preference.mode===WLR_ANGLE_MODE)select.value=preference.mode;
        if(typeof preference.reference==='boolean')reference.checked=preference.reference;
      }
    }catch{}
    sync();
  }};
}
