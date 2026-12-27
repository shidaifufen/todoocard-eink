export function categoriesFor(rows) {
  const groups=new Map();
  for(const row of rows||[]) {
    if(!row.category || !row.categoryTitle)continue;
    if(!groups.has(row.category))groups.set(row.category,{id:row.category,title:row.categoryTitle});
  }
  return [...groups.values()];
}

export function branchesFor(rows,category) {
  const groups=new Map();
  for(const row of rows||[]) {
    if(row.category!==category || !row.branch)continue;
    if(!groups.has(row.branch))groups.set(row.branch,{id:row.branch,title:row.branchTitle||row.branch});
  }
  return [...groups.values()];
}

export function versionsFor(rows,category,branch) {
  return (rows||[]).filter(row=>row.category===category && row.branch===branch && row.url);
}

export function flattenCatalog(catalog) {
  return catalog.categories.flatMap(category => category.branches.flatMap(branch =>
    branch.versions.map(version => ({
      title:branch.title, category:category.id, categoryTitle:category.title,
      branch:branch.id, branchTitle:branch.title, version:version.id, versionName:version.name,
      url:version.url, group:category.title, description:branch.description || category.title + ' · ' + branch.title,
    }))));
}

export function catalogChoices(rows, query, selected = {}) {
  const keyword = query.trim().toLowerCase();
  const matches = rows.filter(row => [row.title,row.group,row.description,row.versionName,row.version]
    .join(' ').toLowerCase().includes(keyword));
  const categories = categoriesFor(matches);
  const categoryIndex = Math.max(0, categories.findIndex(item => item.id === selected.category));
  const category = categories[categoryIndex]?.id;
  const branches = branchesFor(matches, category);
  const branchIndex = Math.max(0, branches.findIndex(item => item.id === selected.branch));
  const branch = branches[branchIndex]?.id;
  const versions = versionsFor(matches, category, branch);
  const versionIndex = Math.max(0, versions.findIndex(item => item.url === selected.url));
  return {categories,categoryIndex,branches,branchIndex,versions,versionIndex,selected:versions[versionIndex] || null};
}
