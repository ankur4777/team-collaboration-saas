import {browserTimeZone,timeZoneOptions} from './browserTimeZone';

/** No mandatory zone selection. Override only when scheduling for another location. */
export function ScheduleTimeZone({value,onChange,id,disabled=false}:{value:string;onChange:(zone:string)=>void;id:string;disabled?:boolean}){
  const detected=browserTimeZone(),zone=value||detected;
  return <div className="schedule-time-zone">
    <small>Time zone: {zone.replace(/_/g,' ')}{zone===detected?' · Browser detected':' · Saved schedule'}</small>
    <details><summary>Change time zone (optional)</summary>
      <label htmlFor={id}>Time zone<select id={id} value={zone} disabled={disabled} onChange={e=>onChange(e.target.value)}>{timeZoneOptions(zone).map(z=><option key={z} value={z}>{z.replace(/_/g,' ')}</option>)}</select></label>
      <button type="button" className="outline-button" disabled={disabled} onClick={()=>onChange(detected)}>Use browser time zone</button>
      <small>Only change this for a subscription or schedule intended for another location. Enter a valid time zone, e.g. Europe/London.</small>
    </details>
  </div>;
}
