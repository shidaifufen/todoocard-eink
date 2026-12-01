// Editor navigation is transient. Switching tools must never reset image parameters.
export function imageEditorTools({imageKind,kind,scene}) {
  if(imageKind)return [
    {id:'crop',name:'裁切'},{id:'tone',name:'调色'},
    ...(kind==='photo'?[{id:'caption',name:'信息带'}]:[]),{id:'presets',name:'预设'},
  ];
  return [
    {id:'tone',name:'调色'},
    ...(scene==='music'?[{id:'layout',name:'版式'},{id:'lyrics',name:'歌词'}]:[]),
    {id:'presets',name:'预设'},
  ];
}

export function selectedEditorTool(data,requested=data.editorTool) {
  const tools=imageEditorTools(data);
  return {editorTools:tools,editorTool:tools.some(t=>t.id===requested)?requested:'tone'};
}
