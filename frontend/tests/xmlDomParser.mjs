class NodeElement {
  constructor(name, attributes, parent, namespaces) {
    this.name=name;this.localName=name.includes(':')?name.split(':').at(-1):name;this.parent=parent;this.children=[];this.ownText=''
    this.namespaces={...namespaces};for(const[key,value]of Object.entries(attributes))if(key==='xmlns')this.namespaces['']=value;else if(key.startsWith('xmlns:'))this.namespaces[key.slice(6)]=value
    const prefix=name.includes(':')?name.split(':')[0]:'';this.namespaceURI=this.namespaces[prefix]??'';this.attributes=attributes
  }
  get textContent(){return this.ownText+this.children.map(child=>child.textContent).join('')}
  getAttribute(name){return this.attributes[name]??null}
  getAttributeNS(namespace,local){for(const[name,value]of Object.entries(this.attributes)){const prefix=name.includes(':')?name.split(':')[0]:'';const localName=name.includes(':')?name.split(':').at(-1):name;if(localName===local&&this.namespaces[prefix]===namespace)return value}return null}
  getElementsByTagNameNS(namespace,local){const result=[];for(const child of this.children){if((namespace==='*'||child.namespaceURI===namespace)&&child.localName===local)result.push(child);result.push(...child.getElementsByTagNameNS(namespace,local))}return result}
}

export class SyntheticDOMParser {
  parseFromString(source){
    const document={documentElement:null,getElementsByTagNameNS(namespace,local){if(!this.documentElement)return[];const root=this.documentElement;return[((namespace==='*'||root.namespaceURI===namespace)&&root.localName===local)?[root]:[],root.getElementsByTagNameNS(namespace,local)].flat()}}
    const stack=[]
    try{
      for(const token of source.match(/<[^>]+>|[^<]+/gu)??[]){
        if(token.startsWith('<?')||token.startsWith('<!'))continue
        if(token.startsWith('</')){stack.pop();continue}
        if(token.startsWith('<')){const selfClosing=/\/>$/u.test(token);const content=token.slice(1,selfClosing?-2:-1).trim();const name=/^[^\s]+/u.exec(content)?.[0];if(!name)throw new Error();const attributes={};for(const match of content.slice(name.length).matchAll(/([^\s=]+)\s*=\s*"([^"]*)"/gu))attributes[match[1]]=match[2];const parent=stack.at(-1);const node=new NodeElement(name,attributes,parent,parent?.namespaces??{});if(parent)parent.children.push(node);else document.documentElement=node;if(!selfClosing)stack.push(node)}
        else if(stack.length)stack.at(-1).ownText+=token.replaceAll('&amp;','&').replaceAll('&lt;','<').replaceAll('&gt;','>')
      }
      if(stack.length)throw new Error()
    }catch{document.documentElement=new NodeElement('parsererror',{},null,{})}
    return document
  }
}
