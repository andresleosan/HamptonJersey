import {api} from "./api.js";
import {categoryOf,fieldsFor} from "../../server/listing-category.js";

export const defaults={operation:"sale",country:"Jersey",availability:"for_sale",use:"residential",currency:"GBP",property_type:"House",location:"",parish:"",price:"",bedrooms:"",bathrooms:"",housing_category:""};
export function propertyBody(form,copy){
  const {use,operation,availability,country,property_type,location,price,parish,bedrooms,bathrooms,currency,housing_category}=form;
  const fields=fieldsFor(form);
  return {use,operation,availability,country:country.trim(),property_type:property_type.trim(),location:location.trim(),matchable:0,
    title:copy.title,summary:copy.summary,description:copy.description,
    ...(price!==""?{[fields.price]:Number(price),currency:categoryOf(form)==="international"?currency:"GBP",...(operation==="rent"?{rent_period:"month"}:{})}:{}),
    ...(fields.housing&&housing_category?{housing_category}:{}),
    ...(country==="Jersey"&&parish?{parish}:{}),
    ...(fields.rooms&&bedrooms!==""?{bedrooms:Number(bedrooms)}:{}),
    ...(fields.rooms&&bathrooms!==""?{bathrooms:Number(bathrooms)}:{})};
}
export const money=(n,currency="GBP")=>new Intl.NumberFormat("en-GB",{style:"currency",currency}).format(n);
export function billText(bill){
  const parts=bill.lines.map(line=>{
    const rate=String(line.rate).trim(), qty=Number(line.quantity);
    if(!line.description.trim()||!Number.isInteger(qty)||qty<=0||qty>99999||!/^\d{1,8}(\.\d{1,2})?$/.test(rate))throw new Error("Check the description, whole quantity and rate for each item.");
    const pence=Math.round(Number(rate)*100)*qty;
    return {pence,row:line.description.trim()+"\n"+qty+" × "+money(Number(rate))+"       "+money(pence/100)};
  });
  if(!parts.length || !bill.customer.trim() || !bill.number.trim() || !bill.date)throw new Error("Complete the invoice number, date, customer and items.");
  const total=parts.reduce((a,b)=>a+b.pence,0);
  if(!Number.isSafeInteger(total))throw new Error("Invoice total is too large.");
  return ["Invoice no. "+bill.number+"     "+bill.date,"Bill to\n"+bill.customer,bill.reference,parts.map(p=>p.row).join("\n\n"),"Total due     "+money(total/100),bill.notes].filter(Boolean).join("\n\n");
}
export async function requestWork(body,update,signal){
  const {id}=await api("/admin/work",{method:"POST",body});
  for(let n=0;n<145;n++){
    await new Promise(resolve=>setTimeout(resolve,n<9?1200:2000));
    signal.throwIfAborted();
    const job=await api("/admin/work/"+id);
    if(job.state==="ready")return job.result;
    if(job.state==="failed")throw new Error("Hermes could not complete this task. Check the input and try again.");
    update(job.state==="processing"?"Hermes is working…":"Waiting for Hermes…");
  }
  throw new Error("The request took too long. Your files are still here.");
}
