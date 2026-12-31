'use strict';
// From the original 3.1 KERNEL.DEF and USER.DEF in EXTRACT.
const api={
 KERNEL:{WaitEvent:30, InitTask:91, GetWinFlags:132},
 USER:{InitApp:5,PostQuitMessage:6,SetTimer:10,KillTimer:12,SetWindowText:37,CreateWindow:41,
       ShowWindow:42,DestroyWindow:53,RegisterClass:57,DefWindowProc:107,GetMessage:108,
       TranslateMessage:113,DispatchMessage:114,UpdateWindow:124,LoadCursor:173}
};
function ordinal(name){
 const [mod,fn]=name.split('.');
 if(!api[mod] || !(fn in api[mod]))throw Error('Unknown API '+name);
 return {module:Object.keys(api).indexOf(mod)+1,ordinal:api[mod][fn]};
}
module.exports={api, ordinal};
