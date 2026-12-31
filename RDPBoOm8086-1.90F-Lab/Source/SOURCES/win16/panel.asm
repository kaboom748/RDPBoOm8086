; RDPCON native Win16. 8086 instruction set. API calls use FAR PASCAL.
; Single visible status window. DOS writes are never made in a callback.
; Reopen the DOS character device on every tick to recover after a VM switch.
cpu 8086
bits 16
section .data
    times 32 db 0
instance:
    dw 0
previous:
    dw 0
cmdShow:
    dw 0
mainWnd:
    dw 0
stateWnd:
    dw 0
footerWnd:
    dw 0
chosen:
    dw 0
modeData:
    dw 0
outText:
    dw 0
msg:
    times 20 db 0
wc:
    dw 0
    dw 0,0
    dw 0,0,0,0,0
    dw 6
    dw 0,0
    dw className,0
className:
    db 'RdpBoOmStatus04',0
caption:
    db 'RDPBoOm8086  -  Windows link',0
staticName:
    db 'STATIC',0
standardText:
    db 'Standard mode',0
enhancedText:
    db '386 enhanced mode',0
unknownText:
    db 'Windows mode not identified',0
opening:
    db 'Opening RDPINFO...',0
writeOK:
    db 'Local write OK. Host receipt unknown.',0
writeFail:
    db 'Cannot write to RDPINFO.',0
regular:
    db 'Not a device. File left unchanged.',0
absent:
    db 'RDPINFO unavailable. Check CONFIG.SYS.',0
period:
    db 'Updates every 12 seconds. Close to stop.',0
noTimer:
    db 'No timer. Close and reopen to retry.',0
device:
    db 'RDPINFO',0
wstd:
    db 'WSTD',13,10
w386:
    db 'W386',13,10
wunk:
    db 'WUNK',13,10
wend:
    db 'WEND',13,10
section .text
entry:
    ; Windows supplies initial BX/CX and sets up the task stack in InitTask.
    api KERNEL.InitTask
    or ax, ax
    je short abort
    mov [instance], di
    mov [previous], si
    mov [cmdShow], dx
    xor ax, ax
    push ax
    api KERNEL.WaitEvent
    mov ax, [instance]
    push ax
    api USER.InitApp
    or ax, ax
    je short abort
    cmp word [previous], 0
    jne short abort
    mov word [wc+2], wndProc
    mov [wc+4], cs
    mov [wc+24], ds
    mov ax, [instance]
    mov [wc+10], ax
    xor ax, ax
    push ax
    push ax
    mov ax, 32512
    push ax
    api USER.LoadCursor
    mov [wc+14], ax
    push ds
    mov ax, wc
    push ax
    api USER.RegisterClass
    or ax, ax
    jne short create
abort:
    mov ax, 0x4c01
    int 0x21
create:
    push ds
    mov ax, className
    push ax
    push ds
    mov ax, caption
    push ax
    mov ax, 0x00ca
    push ax
    xor ax, ax
    push ax
    mov ax, 0x8000
    push ax
    xor ax, ax
    push ax
    mov ax, 416
    push ax
    mov ax, 156
    push ax
    xor ax, ax
    push ax
    push ax
    mov ax, [instance]
    push ax
    xor ax, ax
    push ax
    push ax
    api USER.CreateWindow
    or ax, ax
    je short abort
    mov [mainWnd], ax
    api KERNEL.GetWinFlags
    and ax, 0x30
    mov di, wstd
    mov si, standardText
    cmp ax, 0x10
    je short haveMode
    mov di, w386
    mov si, enhancedText
    cmp ax, 0x20
    je short haveMode
    mov di, wunk
    mov si, unknownText
haveMode:
    mov [modeData], di
    mov dx, 10
    call child
    or ax, ax
    je short childFailed
    mov si, opening
    mov dx, 45
    call child
    or ax, ax
    je short childFailed
    mov [stateWnd], ax
    mov si, period
    mov dx, 80
    call child
    or ax, ax
    je short childFailed
    mov [footerWnd], ax
    jmp short show
childFailed:
    mov ax, [mainWnd]
    push ax
    api USER.DestroyWindow
    jmp near abort
show:
    mov ax, [mainWnd]
    push ax
    mov ax, [cmdShow]
    or ax, ax
    jne short showNow
    inc ax
showNow:
    push ax
    api USER.ShowWindow
    mov ax, [mainWnd]
    push ax
    api USER.UpdateWindow
    call heartbeat
    mov ax, [mainWnd]
    push ax
    mov ax, 1
    push ax
    mov ax, 12000
    push ax
    xor ax, ax
    push ax
    push ax
    api USER.SetTimer
    or ax, ax
    jne short pump
    mov ax, [footerWnd]
    push ax
    push ds
    mov ax, noTimer
    push ax
    api USER.SetWindowText
pump:
    push ds
    mov ax, msg
    push ax
    xor ax, ax
    push ax
    push ax
    push ax
    api USER.GetMessage
    or ax, ax
    je short quit
    cmp word [msg+2], 0x0113
    jne short dispatch
    mov ax, [mainWnd]
    cmp ax, [msg]
    jne short dispatch
    cmp word [msg+4], 1
    jne short dispatch
    call heartbeat
    jmp short pump
dispatch:
    push ds
    mov ax, msg
    push ax
    api USER.TranslateMessage
    push ds
    mov ax, msg
    push ax
    api USER.DispatchMessage
    jmp short pump
quit:
    mov ax, wend
    call writeStatus
    mov ax, 0x4c00
    int 0x21

; Static child. Arguments SI=string and DX=position (also its unique ID).
child:
    push ds
    mov ax, staticName
    push ax
    push ds
    push si
    mov ax, 0x5000
    push ax
    mov ax, 1
    push ax
    mov ax, 6
    push ax
    push dx
    mov ax, 390
    push ax
    mov ax, 35
    push ax
    mov ax, [mainWnd]
    push ax
    push dx
    mov ax, [instance]
    push ax
    xor ax, ax
    push ax
    push ax
    api USER.CreateWindow
    ret

heartbeat:
    mov ax, [modeData]
    call writeStatus
    mov ax, [stateWnd]
    push ax
    push ds
    mov ax, [outText]
    push ax
    api USER.SetWindowText
    ret

; No create or truncate. DOS device handling is left to Windows.
writeStatus:
    mov [chosen], ax
    mov word [outText], absent
    mov dx, device
    mov ax, 0x3d41
    int 0x21
    jb short afterClose
    mov bx, ax
    mov word [outText], regular
    mov ax, 0x4400
    int 0x21
    jb short close
    and dl, 0x80
    je short close
    mov word [outText], writeFail
    mov dx, [chosen]
    mov cx, 6
    mov ah, 0x40
    int 0x21
    jb short close
    cmp ax, 6
    jne short close
    mov word [outText], writeOK
close:
    mov ah, 0x3e
    int 0x21
    jae short afterClose
    mov word [outText], writeFail
afterClose:
    ret

; This callback is in fixed code and does not reference instance data.
; HWND, message, wParam, lParam arrive left-to-right on the caller's stack.
wndProc:
    inc bp
    push bp
    mov bp, sp
    cmp word [bp+12], 2
    je short destroyed
    pop bp
    dec bp
    tail USER.DefWindowProc
destroyed:
    push ds
    mov ax, [bp+14]
    push ax
    mov ax, 1
    push ax
    api USER.KillTimer
    xor ax, ax
    push ax
    api USER.PostQuitMessage
    pop ds
    xor dx, dx
    xor ax, ax
    pop bp
    dec bp
    retf 10
