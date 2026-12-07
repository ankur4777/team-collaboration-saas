import {ShieldCheck,UserRound} from 'lucide-react';
import ThemedPicker,{type PickerOption} from './ThemedPicker';

type Role='member'|'admin';
interface Props {label:string;value:Role;onChange:(role:Role)=>void;disabled?:boolean;allowAdmin?:boolean;memberLabel?:string;fullWidth?:boolean}
const options:PickerOption<Role>[]=[{value:'member',label:'Employee',icon:UserRound},{value:'admin',label:'Admin',icon:ShieldCheck}];
export default function RolePicker({allowAdmin=true,memberLabel='Employee',...props}:Props){
  const roleOptions=options.map(option=>option.value==='member'?{...option,label:memberLabel}:option);
  return <ThemedPicker {...props} options={allowAdmin?roleOptions:roleOptions.slice(0,1)}/>;
}
