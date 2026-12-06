import {pessoasDocumentais} from './documentos-pessoas.js';
import {menorDeIdade,cpfDispensado} from './pessoa-menor.js';
import {cpfValido,cnpjValido,ehPJ} from './requisitos-moradores.js';

export const documentoPorDeclarante = tipo => ['dec_renda','dec_endereco','termo_veracidade'].includes(tipo);

export function declarantesComerciais(ficha,referencia) {
  return pessoasDocumentais(ficha).filter(({papel,pessoa})=>papel!=='ocupante'&&typeof pessoa.nome==='string'&&pessoa.nome.trim()).map(item=>{
    const {id,papel,pessoa}=item;
    const parte=id.startsWith('corequerentes:') ? (ficha.corequerentes||[]).find(x=>id===`corequerentes:${x.id}`||id===`corequerentes:${x.id}:conjuge`) : null;
    const rotulo={requerente:'Requerente principal',conjuge:'Cônjuge',corequerente:'Outro requerente','conjuge de corequerente':'Cônjuge de outro requerente'}[papel];
    const eConjuge=papel==='conjuge'||papel==='conjuge de corequerente';
    const pj=ehPJ(pessoa);
    const representado=menorDeIdade(pessoa,referencia)||papel==='corequerente'&&['menor','representado'].includes(parte?.tipo);
    const rep=parte?.representanteId==='principal'?ficha.requerente:(ficha.corequerentes||[]).find(x=>x.id===parte?.representanteId&&!['menor','representado'].includes(x.tipo))?.pessoa;
    const cpfRepresentante=pessoa.cpfRepresentante||pessoa.representanteCpf;
    const representante=pj?{nome:pessoa.representante,cpf:cpfValido(cpfRepresentante)?cpfRepresentante:''}:representado?rep:null;
    const falta=[];
    if(pj ? !cnpjValido(pessoa.cnpj) : !cpfDispensado(pessoa,referencia)&&!cpfValido(pessoa.cpf))falta.push(pj?'CNPJ válido do declarante':'CPF válido do declarante');
    if((pj||representado)&&(!representante?.nome?.trim()||(!pj&&(!cpfValido(representante.cpf)||ehPJ(representante)||menorDeIdade(representante,referencia)||representante===pessoa)))) falta.push('representante válido no cadastro');
    return {...item,rotulo,representado,representante,falta,
      estadoCivil:pessoa.estadoCivil||(eConjuge?(parte?.pessoa||ficha.requerente)?.estadoCivil:'')||''};
  });
}

export function opcoesDeclaracao(ficha,tipo,referencia) {
  return documentoPorDeclarante(tipo)?declarantesComerciais(ficha,referencia):[];
}

// Um modelo próprio pode conservar o texto antigo mesmo depois de o valor vir
// da pessoa. Bloqueia rótulos familiares explícitos junto ao marcador, sem
// transformar automaticamente termos jurídicos salvos pelo usuário.
export function modeloRendaRotulaValorComoFamiliar(modelo) {
  const texto=String(modelo||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  const familiar=/(?:\brenda(?:\s+(?:mensal|total|bruta|liquida))*\s+familiar\b|\brendimentos?\s+(?:mensais?\s+)?familiares?\b|\brenda(?:\s+mensal)?\s+d[eo]\s+(?:(?:seu|meu|respectivo)\s+)?(?:(?:grupo|nucleo)\s+familiar|familia)\b|\b(?:grupo|nucleo)\s+familiar\s+(?:recebe|aufere|percebe|tem)\b)/g;
  const individual=/\b(?:renda|rendimentos?)(?:\s+(?:mensal|mensais|total|bruta|liquida))*\s+(?:individual|individuais|pessoal|pessoais)\b/g;
  const semHtml=s=>s.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ');
  for(const titulo of texto.matchAll(/\{\{titulo:([\s\S]*?)\}\}|<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/g)){
    if([...semHtml(titulo[1]||titulo[2]).matchAll(familiar)].length)return true;
  }
  for(const paragrafo of texto.split(/(?=\{\{p:)|<\/p>|\r?\n\s*\r?\n/)){
    const linhas=semHtml(paragrafo).split(/[.!?](?=\s|$)/);
    for(const frase of linhas){
      const marker=/\{\{\s*renda\s*\}\}/g;
      for(const m of frase.matchAll(marker)){
        const f=[...frase.matchAll(familiar)], i=[...frase.matchAll(individual)];
        const distancia=ref=>ref.index<m.index?m.index-ref.index-ref[0].length:ref.index-m.index-m[0].length;
        const familia=Math.min(...f.map(distancia));
        if(familia<=120&&familia<=Math.min(...i.map(distancia)))return true;
      }
    }
  }
  return false;
}
