export const isListRequestPath = path => /\/roadAreaPortrait(?:\/home\/frontPage|V2\/home)\/queryList\/pagination$/.test(path);
export const isDetailRequestPath = path => path.includes('/roadAreaPortraitDetails/')
  || /\/roadAreaPortraitV2\/(?!home\/|threshold\/)/.test(path);
