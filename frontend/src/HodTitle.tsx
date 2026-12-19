import type {Person} from './api';
import './HodTitle.css';

export default function HodTitle({person}:{person?:Pick<Person,'hod_department'>|null}){
  const department=person?.hod_department?.trim();
  return department?<span className="hod-name-label" title={'Head of Department · '+department}>HOD ({department})</span>:null;
}
