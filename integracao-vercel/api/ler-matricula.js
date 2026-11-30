import {ErroIA} from '../server/openai.js';
import {exigirUsuarioIA} from '../server/ia-auth.js';
import {podeLerMatriculaIA} from '../src/ia-permissoes.js';
export default async function handler(req,res){
 res.setHeader('Cache-Control','private, no-store');
 if(req.method!=='POST')return res.status(405).json({message:'Use POST.'});
 if(!/^Bearer \S+$/.test(req.headers.authorization||''))return res.status(401).json({message:'Entre novamente.'});
 try{
  const body=typeof req.body==='string'?req.body:JSON.stringify(req.body);
  if(body.length>4250000)return res.status(413).json({message:'Envie um arquivo de até 3 MB.'});
  // IA-C7: a sessão e a permissão são conferidas aqui antes de repassar o arquivo ao leitor.
  await exigirUsuarioIA(req,{permitido:podeLerMatriculaIA,negado:'Sem permissão para o Leitor de Matrículas IA. A leitura é para Projetos e administradores.'});
  const r=await fetch('https://leitor-de-matriculas.vercel.app/api/integracao-nui',{method:'POST',redirect:'error',headers:{Authorization:req.headers.authorization,'Content-Type':'application/json'},body,signal:AbortSignal.timeout(270000)});
  const data=await r.json();return res.status(r.status).json(data);
 }catch(e){
  if(e instanceof ErroIA)return res.status(e.status).json({message:e.message});
  return res.status(503).json({message:'O Leitor de Matrículas IA está indisponível. Tente novamente.'});
 }
}
