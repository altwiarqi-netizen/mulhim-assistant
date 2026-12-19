// Web copy only: ask the browser not to clear saved participations when storage runs low.
if(navigator.storage&&navigator.storage.persist)navigator.storage.persist().catch(()=>{});
