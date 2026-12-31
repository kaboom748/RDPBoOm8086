; Local /WEB driver exercise. Only CLOSE on an exact four-letter DOS
; device command with CR/LF enters popKeyword. VIEW150 can also call
; popRun directly while holding the private stack and workspace lock.
; Preserve all other four-letter mode commands and ordinary log records.
popKeyword:
%ifdef FULL155
    ; modeWeb already supplied the case-folded words in AX and DX.
%else
    mov ax, [bx]
    and ax, 0xdfdf
    mov dx, [bx+2]
    and dx, 0xdfdf
%endif
    cmp ax, 0x4544
    jne short popBeep
    cmp dx, 0x4f4d
    jne short popOther
    xor dl, dl
    jmp short popLocal
popBeep:
    cmp ax, 0x4542
    jne short popOther
    cmp dx, 0x5045
    jne short popOther
    mov dl, 1
    jmp short popLocal
popOther:
    jmp near modeLegacy
popLocal:
    mov word [nbyte], 0
    ; Reject a lost LAN profile, a nested call or any current TCP owner.
    ; The device dispatcher restores flags (including IF) on return.
    cli
    cmp byte [lanOwner], 2
    ja short popBusy
%ifdef FULL154
    mov al, [idleLock]
    or al, [umMode]
    or al, [tcpState]
%else
    cmp byte [idleLock], 0
    jne short popBusy
    cmp byte [umMode], 0
    jne short popBusy
    cmp byte [tcpState], 0
%endif
    jne short popBusy
    mov byte [idleLock], 1
    mov [popAudio], dl
    mov [lanSS], ss
    mov [lanSP], sp
    mov ax, cs
    mov ss, ax
%ifdef RAM140
    mov sp, [lanStackTop]
%else
    mov sp, [residentCount]
%endif
    push cs
    pop es
    sti
    call popRun
    cli
    mov ss, [cs:lanSS]
    mov sp, [cs:lanSP]
    mov byte [cs:idleLock], 0
popBusy:
    ret

; No DOS services, INT 28h or program launches during this synchronous
; request. The existing timer continues ticking. The packet callback only
; deposits a frame in lanBuf, never in the private save area.
popRun:
%ifdef APP170F
    call pfSilence
%endif
%ifdef VIEW150
    ; A decision is valid for this invocation only. Do not take over a
    ; busy console. INT 16h/01 checks the next key without reading it.
    mov word [vwApproved], 0
    cmp byte [vwState], 1
    jne short vwShow
%ifdef APP170C
    ; Legacy status may discard queued enhanced keys. Check indices only.
%ifdef OPT190F
    call rbBdaKeys
%else
    mov ax, 0x40
    mov es, ax
    mov ax, [es:26]
    cmp ax, [es:28]
%endif
    push cs
    pop es
    jne short vwReturn
%endif
    mov ah, 1
%ifdef APP170D
    call ldKey
%else
    int 0x16
%endif
    jne short vwReturn
vwShow:
    call vwPopup
vwReturn:
    push cs
    pop es
    cld
    ret
vwPopup:
%endif
    xor ax, ax
    mov [popArmed], al
%ifdef FULL154
    ; popClock clears toneNext for both cues.
%else
    mov [toneNext], ax
%endif
%ifdef FULL153
    mov [toneBusy], ax
%else
    mov [toneOwn], al
    mov [toneBusy], al
%endif
    mov word [popUnlock], 22
    cmp byte [popAudio], 0
    jne short popSound
    call popSelect
    jb short popBusy
    cmp byte [popAudio], 0
    je short popText
popSound:
    ; With no visible prompt, do not take keys if the speaker is busy.
    call popGate
    jne short popBusy
    jmp near popPrepare
popText:
%ifdef NET142
    call dlgRecords
    rep movsw
    movsb
    mov ax, [textCols]
%else
    mov ax, [textVbe]
    mov [dlgVbe], ax
    ; Both pairs keep the mode byte immediately before the page.
    mov ax, [textNumber]
    mov [dlgMode], ax
    mov al, [textMono]
    mov [dlgMono], al
    mov ax, [textCols]
    mov [dlgCols], ax
%endif
    mov dx, 0x0c26
    cmp al, 39
    jb short popCompact
    cmp ah, 13
    jae short popLayout
popCompact:
%ifdef VIEW150
    ; The full approval text must fit on the actual screen.
    cmp byte [vwState], 1
    je short popBusy
%endif
    mov dx, 0x0b13
popLayout:
    mov [dlgWidth], dx
    sub ax, dx
    shr al, 1
    shr ah, 1
    mov [dlgLeft], ax
%ifdef FULL154
    ; The SYS save area is always in CS.
%else
    mov [dlgSeg], cs
%endif
    xor ax, ax
    mov [dlgWrite], al
    mov byte [popSeconds], 30
    mov bh, [dlgPage]
    mov ah, 3
    int 0x10
    mov [dlgCursor], dx
    mov [dlgShape], cx
    mov ch, 32
    mov ah, 1
    int 0x10
    call dlgCells
    call dlgFrame
%ifdef VIEW150
%ifdef FULL153
    cmp byte [vwState], 1
    jne short rkDemo
    mov si, vwNotice
    cmp byte [rkMode], 0
    je short rkShow
%ifdef FULL154
%ifdef FULL155
%ifdef FULL170
    mov al, [rmDesk]
    mov si, rkNotice
    or al, al
    je short rkShow
    mov si, rmNotice
    cmp al, 1
    je short mcPrompt
    mov si, mcNotice
    cmp al, 2
    je short mcPrompt
    mov si, mtNotice
%else
    mov si, mcNotice
    cmp byte [rmDesk], 2
    je short mcPrompt
    mov si, rkNotice
    cmp byte [rmDesk], 1
    jne short rkShow
    mov si, rmNotice
%endif
mcPrompt:
%else
    mov si, rkNotice
    cmp byte [rmDesk], 1
    jne short rkShow
    mov si, rmNotice
%endif
    call dlgTable
    mov si, rkTyping
%else
    mov si, rkNotice
%endif
rkShow:
    call dlgTable
    mov si, rkStopHint
    jmp short popLabels
rkDemo:
%else
    mov si, vwNotice
    cmp byte [vwState], 1
    je short popLabels
%endif
%endif
    mov si, popWide
%ifdef FULL153
    ; The compact dual-layout table below serves both widths.
%else
    cmp byte [dlgWidth], 38
    je short popLabels
    mov si, popTiny
%endif
popLabels:
    call dlgTable
%ifdef RAM140
    mov si, popCommon
    call dlgTable
%endif
    call popMeter
popPrepare:
    ; Discard only events already queued at the local test prompt.
    mov cx, 32
popDrain:
    mov ah, 1
%ifdef APP170D
    call ldKey
%else
    int 0x16
%endif
    je short popReady
%ifdef VIEW150
    ; Input arriving while drawing also belongs to the caller.
    cmp byte [vwState], 1
    je short popCancel
%endif
    xor ah, ah
%ifdef APP170D
    call ldKey
%else
    int 0x16
%endif
%ifdef FULL155
%ifdef APP170E
    loop popDrain
popCancel:
    jmp near popRestore
%else
    loop popDrain
    jmp short popCancel
%endif
%else
    loop popDrain
    jmp near popRestore
%endif
popReady:
%ifdef APP170E
    call leOpen
%endif
    call popGate
    mov [toneBusy], al
    mov word [toneSeq], toneRequest
    call popClock
popLoop:
    call popTick
    jb short popCancel
    cmp ax, 546
    jae short popTimeout
    cmp byte [popAudio], 0
    jne short popKeys
    call popDisplay
popKeys:
%ifdef APP170E
    cmp byte [leState], 4
    je short popCheck
    ja short popDecline
%endif
    mov ah, 1
%ifdef APP170D
    call ldKey
%else
    int 0x16
%endif
    je short popLoop
%ifdef VIEW150
    ; Leave an unrelated keystroke queued for the foreground program.
    cmp byte [vwState], 1
    jne short vwTake
    cmp al, 27
    je short vwTake
    cmp ax, 0x4400
    jne short popDecline
vwTake:
%endif
    xor ah, ah
%ifdef APP170D
    call ldKey
%else
    int 0x16
%endif
    cmp al, 27
    je short popDecline
    cmp byte [popAudio], 0
    je short popTextKey
    call popPair
    jb short popLoop
%ifdef VIEW150
    ; No text screen can be granted from graphics. Keep the familiar
    ; double-F10 exercise, but never play the approval cue for a denial.
    cmp byte [vwState], 1
    je short popDecline
%endif
    jmp short popCheck
popTextKey:
    cmp ax, 0x4400
    jne short popLoop
%ifdef APP170E
    cmp byte [leState], 2
    jae short popLoop
%endif
    cmp byte [popArmed], 1
    je short popCheck
    mov ax, [popTicks]
    add ax, 22
    mov [popUnlock], ax
    jmp short popLoop
%ifdef FULL155
%ifdef APP170E
    ; popCancel is just before popReady.
%else
popCancel:
    jmp short popRestore
%endif
%else
popCancel:
    jmp near popRestore
%endif
%ifdef APP170E
popCheck:
    call popTick
    jb short popRestore
%else
popCheck:
    call popTick
    jb short popCancel
%endif
    cmp ax, 546
    jae short popTimeout
%ifdef VIEW150
    ; This is only a candidate. An audio-only test never authorizes a
    ; later text share. Both the feedback and the restore must finish.
    mov al, [vwState]
    mov [vwVote], al
%endif
    mov si, popYes
    mov di, toneYes
    jmp short popResult
popTimeout:
    mov si, popTime
    jmp short popNo
popDecline:
    mov si, popEsc
popNo:
    mov di, toneNo
popResult:
    call toneStop
    mov [toneSeq], di
%ifdef FULL154
    ; The shared clock restarts before the feedback cue.
%else
    mov word [toneNext], 0
%endif
    cmp byte [popAudio], 0
    jne short popPlay
    push si
    call dlgSame
    pop si
    jb short popRestore
    call popOutcome
popPlay:
    call popClock
popFeedback:
    call popTick
    jb short popRestore
    cmp ax, 16
    jb short popFeedback
%ifdef VIEW150
    add byte [vwVote], 1
%endif
popRestore:
%ifdef APP170E
    call leClose
%endif
    call toneStop
    mov word [toneSeq], 0
    cmp byte [popAudio], 0
    jne short popDone
    call dlgGeometry
    jb short popWipe
%ifdef APP170F
    cmp byte [vwState], 1
    jne short pfModalRestore
    call pfValid
    je short pfModalRestore
    mov byte [vwVote], 0
    call pfOldPage
    jne short popWipe
pfModalRestore:
%endif
    mov byte [dlgWrite], 1
    call dlgCells
    mov dx, [dlgCursor]
    mov bh, [dlgPage]
    mov ah, 2
    int 0x10
    mov cx, [dlgShape]
    mov ah, 1
    int 0x10
%ifdef VIEW150
    cmp byte [vwVote], 2
    jne short popWipe
    cmp byte [vwState], 1
    jne short popWipe
    call dlgSame
    jb short popWipe
    mov ah, 1
%ifdef APP170D
    call ldKey
%else
    int 0x16
%endif
    jne short popWipe
    mov byte [vwApproved], 1
%endif
%ifdef FULL155
popWipe:
    mov cx, 640
    jmp near popClearWords
%else
popWipe:
    push cs
    pop es
    cld
    xor ax, ax
    mov di, popSave
    mov cx, 640
    rep stosw
%endif
popDone:
    ret

; A 16-bit elapsed interval is unambiguous for this bounded test.
; The watchdog exits if local BIOS ticks stop advancing.
popClock:
    mov ax, [lanTicks]
    mov [popStart], ax
%ifdef FULL154
    xor ax, ax
    mov [popTicks], ax
    mov [toneNext], ax
    dec ax
    mov [popBudget], ax
%else
    mov word [popTicks], 0
    mov word [popBudget], 65535
%endif
    ret
popTick:
    cmp byte [popAudio], 0
    jne short popListen
%ifdef APP170F
    cmp byte [vwState], 1
    jne short pfModalTick
    call pfValid
    jne short popBad
pfModalTick:
%endif
    call dlgSame
    jb short popBad
    jmp short popNow
popListen:
    ; The gate must still match our own tone, including the silent gaps.
    call popGate
    cmp byte [toneOwn], 0
    je short popQuiet
%ifdef FULL155
    xor al, 3
popQuiet:
%else
    cmp al, 3
    jne short popBad
    jmp short popNow
popQuiet:
%endif
    or al, al
    jne short popBad
popNow:
    mov ax, [lanTicks]
    sub ax, [popStart]
    cmp ax, [popTicks]
    jb short popBad
    jne short popMoved
    sub word [popBudget], 1
    je short popBad
    jmp short popScale
popMoved:
    mov word [popBudget], 65535
popScale:
    mov [popTicks], ax
    cmp ax, 546
    jae short popReturn
    ; Approximate hundredths for the shared beeper and display.
    mov bx, 11
    mul bx
    shr ax, 1
    mov [dlgElapsed], ax
    call toneStep
    cmp byte [popAudio], 0
    je short popContinue
    cmp byte [toneBusy], 0
    jne short popBad
popContinue:
    mov ax, [popTicks]
popReturn:
    clc
    ret
popBad:
    stc
    ret
%include "AUDIO.INC"

popDisplay:
    cmp byte [popArmed], 0
    jne short popTimer
    cmp ax, [popUnlock]
    jb short popTimer
    mov byte [popArmed], 1
    mov si, popButton
%ifdef RAM140
%else
    cmp byte [dlgWidth], 38
    je short popButtonHere
    mov si, popSmallButton
%endif
popButtonHere:
    call dlgTable
popTimer:
    mov ax, [dlgElapsed]
%ifdef FULL155
    mov bl, 100
    div bl
%else
    xor dx, dx
    mov bx, 100
    div bx
%endif
    mov ah, 30
    sub ah, al
    cmp ah, [popSeconds]
%ifdef FULL155
    jne short popUpdate
    ret
popUpdate:
    mov [popSeconds], ah
%else
    je short popDisplayed
    mov [popSeconds], ah
    jmp near popMeter
popDisplayed:
    ret
%endif

popMeter:
    mov dx, 0x070f
    cmp byte [dlgWidth], 38
    jne short popDigits
    mov dx, 0x0702
    xor cx, cx
    mov cl, [popSeconds]
    mov bl, 0x1b
    cmp cl, 5
    ja short popBar
    mov bl, 0x1e
popBar:
    mov al, 219
    call dlgSpan
    add dl, [popSeconds]
    mov cl, 30
    sub cl, [popSeconds]
    je short popWideDigits
    mov al, 176
    mov bl, 0x19
    call dlgSpan
popWideDigits:
    mov dl, 33
popDigits:
    xor ax, ax
    mov al, [popSeconds]
    mov bl, 10
    div bl
    add ax, 0x3030
    mov bl, 0x1e
    push ax
    call dlgOne
    pop ax
    mov al, ah
%ifdef FULL154
    inc dx
    call dlgOne
    inc dx
%else
    add dl, 1
    call dlgOne
    add dl, 1
%endif
    mov al, 115
    jmp near dlgOne

popOutcome:
    push si
    mov dx, 0x0801
    mov bl, 0x1f
    mov al, 32
    xor cx, cx
    mov cl, [dlgWidth]
    sub cl, 2
    push cx
    call dlgSpan
    pop cx
    add dh, 1
    mov al, 32
    call dlgSpan
    pop si
%ifdef FULL154
    mov dx, 0x0804
    cmp byte [dlgWidth], 38
    jne short popEndText
    mov dx, 0x090d
%else
    mov dx, 0x0801
    cmp byte [dlgWidth], 38
    jne short popEndText
    mov dx, 0x090a
%endif
popEndText:
    cld
    lodsb
    mov bl, al
    jmp near dlgLetter

%ifdef VIEW150
vwApproved:
    db 0
vwVote:
    db 0
vwNotice:
%ifdef FULL153
    ; Title is in popCommon for all three prompts.
%else
    db 1,2,0x30,176,177,178,219,' RDPBoOm8086',0
%endif
%ifdef FULL154
    db 1,26,0x30,'LAN VIEW',0
    db 2,3,0x1e,'Share this text screen?',0
    db 3,3,0x1f,'Read-only.',0,255
%ifdef FULL155
%ifdef FULL170
mtNotice:
    db 1,26,0x4f,'LAN TEXT',0
    db 2,3,0x1e,'Screen + clicks + drag?',0,255
%endif
mcNotice:
    db 1,25,0x4f,'LAN CLICK',0
%ifdef FULL170
    db 2,3,0x1e,'Screen + clicks?',0,255
%else
    db 2,3,0x1e,'Share screen and allow clicks?',0,255
%endif
%endif
rmNotice:
    db 1,26,0x4f,'LAN DESK',0
%ifdef FULL170
    db 2,3,0x1e,'Screen + pointer?',0,255
%else
    db 2,3,0x1e,'Share screen',44,' keyboard & pointer?',0,255
%endif
rkNotice:
    db 1,26,0x4f,'LAN KEYS',0
%ifdef FULL170
    db 2,3,0x1e,'Screen + keyboard?',0
%else
    db 2,3,0x1e,'Share screen & keyboard?',0
%endif
rkTyping:
    db 3,3,0x4f,'User can type in DOS.',0,255
rkStopHint:
    db 4,3,0x1f,'Ctrl + both Shifts to stop',0,255
%else
    db 1,26,0x30,'LAN VIEW',0
    db 2,3,0x1e,'Share this text screen?',0
    db 3,3,0x1f,'Read-only access over LAN.',0
%ifdef FULL153
    db 255
%ifdef FULL154
rmNotice:
    db 1,26,0x4f,'LAN DESK',0
    db 2,3,0x1e,'Share screen and allow typing?',0
    db 3,3,0x4f,'User can move the DOS pointer.',0,255
%endif
rkNotice:
    db 1,26,0x4f,'LAN KEYS',0
    db 2,3,0x1e,'Share screen and keyboard?',0
    db 3,3,0x4f,'Remote user can type in DOS.',0,255
rkStopHint:
%endif
    db 4,3,0x1f,'Ctrl + both Shifts stops sharing',0
    db 255
%endif
%endif
popWide:
%ifdef FULL153
%ifdef FULL154
    db 254,25,1,5,3,0x30,'SYS DEMO',0
    db 254,3,3,2,2,0x1e,'Local test only.',0
%else
    db 254,25,1,5,3,0x30,'SYS DEMO',0
    db 254,3,3,2,2,0x1e,'Test approval?',0
    db 254,3,4,1,4,0x1f,'Local demo only.',0
    db 254,26,9,15,9,0x4f,'   ',0
%endif
%else
    db 1,2,0x30,176,177,178,219,' RDPBoOm8086',0
    db 1,25,0x30,'SYS DEMO',0
    db 3,3,0x1e,'Simulate an access request?',0
    db 4,3,0x1f,'Local test. No connection opens.',0
%endif
%ifdef RAM140
%ifdef NET142
    db 255
popCommon:
%ifdef FULL153
    db 254,2,1,1,1,0x30,176,177,178,219,' RDPBoOm8086',0
%endif
    db 254,21,9,1,9,0x70,' Esc ',0
    db 254,26,9,6,9,0x4f,' Decline ',0
%else
    db 9,21,0x70,' Esc ',0,9,26,0x4f,' Decline ',0,255
popCommon:
%endif
    db 254,3,6,1,7,0x1b,'Auto-decline',0
    db 254,2,9,1,8,0x17,' F10  Please wait',0,255
popButton:
    db 254,2,9,1,8,0x70,' F10 ',0
    db 254,7,9,6,8,0x2f,' Allow once ',0,255
%else
    db 6,3,0x1b,'Auto-decline',0
    db 9,2,0x17,' F10  Please wait',0
    db 9,21,0x70,' Esc ',0,9,26,0x4f,' Decline ',0,255
popButton:
    db 9,2,0x70,' F10 ',0,9,7,0x2f,' Allow once ',0,255
%endif
%ifdef FULL153
    ; Narrow popup uses the same labels as the wide version.
%else
popTiny:
    db 1,1,0x30,'RDPBoOm8086   SYS',0
    db 2,2,0x1e,'Test approval?',0
    db 4,1,0x1f,'Local demo only.',0
    db 5,1,0x1b,'No link opens.',0
%ifdef RAM140
%ifdef NET142
    ; The narrow red button extends three cells beyond its common text.
    db 9,15,0x4f,'   ',0,255
%else
    db 9,1,0x70,' Esc ',0,9,6,0x4f,' Decline    ',0,255
%endif
%else
    db 7,1,0x1f,'Auto-decline',0
    db 8,1,0x17,' F10  Please wait',0
    db 9,1,0x70,' Esc ',0,9,6,0x4f,' Decline    ',0,255
popSmallButton:
    db 8,1,0x70,' F10 ',0,8,6,0x2f,' Allow once ',0,255
%endif
%endif
%ifdef FULL154
popYes:
    db 0x2f,' Approved ',0,255
popEsc:
    db 0x4f,' Declined ',0,255
popTime:
    db 0x70,' Timed out ',0,255
%else
popYes:
    db 0x2f,'    Approved     ',0,255
popEsc:
    db 0x4f,'    Declined     ',0,255
popTime:
    db 0x70,'    Timed out    ',0,255
%endif

%ifdef NET142
; The first six bytes determine whether restoring the original page is
; safe. Displaying further feedback also requires the same active page.
textVbe:
    dw 0
textMono:
    db 0
textNumber:
    db 0
textCols:
    db 0
textRows:
    db 0
textPage:
    db 0
dlgVbe:
    dw 0
dlgMono:
    db 0
dlgMode:
    db 0
dlgCols:
    db 0
dlgRows:
    db 0
dlgPage:
    db 0
%ifdef FULL154
    ; No segment field.
%else
dlgSeg:
    dw 0
%endif
dlgOffset:
    dw popSave+256
%else
textNumber:
    db 0
textPage:
    db 0
textCols:
    db 0
textRows:
    db 0
dlgSeg:
    dw 0
dlgOffset:
    dw popSave+256
dlgMode:
    db 0
dlgPage:
    db 0
dlgVbe:
    dw 0
dlgMono:
    db 0
dlgCols:
    db 0
dlgRows:
    db 0
%endif
dlgWidth:
    db 0
dlgHeight:
    db 0
dlgLeft:
    db 0
dlgTop:
    db 0
dlgWrite:
    db 0
dlgCursor:
    dw 0
dlgShape:
    dw 0
dlgElapsed:
    dw 0
popStart:
    dw 0
popTicks:
    dw 0
popBudget:
    dw 0
popUnlock:
    dw 0
popArmed:
    db 0
popAudio:
    db 0
popSeconds:
    db 0
%include "GEOMETRY.INC"
%include "CELLS.INC"
%include "BEEP.INC"
%ifdef APP170F
%include "POPUI170F.INC"
; Asynchronous text consent for the experimental F profile. The authenticated
; WAIT path owns this state until restoration. Shared visits run on the
; resident private stack. Keyboard IRQs publish only a local psStep result.
pfAT:
    db 0
pfActive:
    db 0
pfSeconds:
    db 0
pfArmed:
    db 0
pfNextRow:
    db 0
pfLast:
    dw 0
pfCue:
    db 0
%ifdef APP170G
; The original INT 10h remains responsible for all display operations.
; While the request is pending, phase 2 watches for quiet output without
; a keyboard intercept. Phase 1 is the visible compact panel. Neither
; hiding nor showing it again may restart the absolute deadline.
pgOld:
    dw 0,0
pgHold:
    db 0
pgRisk:
    db 0
pgInstall:
    pushf
    cli
    cmp word [pgOld+2], 0
    jne short pgInstallFail
    xor ax, ax
    mov es, ax
    mov ax, [es:66]
    or ax, ax
    je short pgInstallFail
    mov bx, cs
    cmp ax, bx
    je short pgInstallFail
    mov [pgOld+2], ax
    mov ax, [es:64]
    mov [pgOld], ax
    mov word [es:64], pgVideo
    mov [es:66], bx
    mov word [pgHold], 4
    mov byte [pfActive], 2
    push cs
    pop es
    popf
    clc
    ret
pgInstallFail:
    push cs
    pop es
    popf
    stc
    ret
pgOwner:
    push es
    xor ax, ax
    mov es, ax
    mov ax, cs
    cmp ax, [es:66]
    jne short pgOther
    cmp word [es:64], pgVideo
pgOther:
    pop es
    ret
pgRemove:
    pushf
    cli
    call pgOwner
    jne short pgOrphan
    xor ax, ax
    mov es, ax
    mov si, pgOld
    mov di, 64
    cld
    movsw
    movsw
    push cs
    pop es
    mov word [pgOld+2], 0
    cmp byte [pgRisk], 0
    je short pgOut
pgOrphan:
    ; Leave a replacement handler and its chain untouched.
    mov byte [vwVote], 0
pgOut:
    mov word [pgHold], 0
    popf
    ret

; Handle application calls before chaining. A BIOS can scroll internally
; from teletype (0Eh) or write-string (13h), without raising another INT.
; The SYS itself only queries mode, display adapter and cursor here.
; Direct VRAM movement or a client bypassing the interrupt cannot be
; intercepted. Never guess at a copied character outside the rectangle.
pgVideo:
    pushf
    cli
    cmp byte [cs:pfActive], 0
    je short pgPass
    cmp ah, 0x0e
    je short pgOutput
    cmp ah, 0x13
    je short pgOutput
    or ah, ah
    je short pgOutput
    cmp ah, 5
    jb short pgPass
    cmp ah, 10
    ja short pgPass
pgOutput:
    mov byte [cs:pgHold], 4
    cmp byte [cs:pfActive], 1
    jne short pgPass
%ifdef OPT190F
    cmp word [cs:driverBusy], 0
%else
    cmp byte [cs:idleLock], 0
    jne short pgConflict
    cmp byte [cs:driverBusy], 0
%endif
    jne short pgConflict
    ; Do not perform a long video restore inside another interrupt, nor
    ; while the caller explicitly has interrupts disabled. In that case
    ; chain immediately and refuse the pending consent at the next safe
    ; opportunity. The caller's stack contains the INT frame above PUSHF.
    push bp
    mov bp, sp
    test byte [bp+9], 2
    pop bp
    je short pgConflict
    push ax
    push dx
    call ltPicFree
    pop dx
    pop ax
    je short pgTake
pgConflict:
    mov byte [cs:pgRisk], 1
pgPass:
    popf
    jmp far [cs:pgOld]
pgTake:
    ; Only the first output following an actual paint needs a restore.
    ; Keep the caller's interrupt frame intact and use the resident stack.
    mov byte [cs:idleLock], 1
    mov byte [cs:pfActive], 2
    push ax
    mov [cs:lanSS], ss
    mov [cs:lanSP], sp
    mov ax, cs
    mov ss, ax
    mov sp, [cs:lanStackTop]
    push bx
    push cx
    push dx
    push si
    push di
    push bp
    push ds
    push es
    push cs
    pop ds
    cld
    sti
    call leClose
    call toneStop
    mov word [toneSeq], 0
    mov byte [popArmed], 0
    mov dl, 2
    call pfBlit
    jb short pgLost
    cmp word [leOld+2], 0
    jne short pgLost
    cmp byte [psState], 2
    jbe short pgReturn
pgLost:
    ; Never accept a key held over a withdrawal or an interrupted vote.
    mov byte [pgRisk], 1
pgReturn:
    mov ax, [lanTicks]
    mov [pfLast], ax
    cli
    pop es
    pop ds
    pop bp
    pop di
    pop si
    pop dx
    pop cx
    pop bx
    mov ss, [cs:lanSS]
    mov sp, [cs:lanSP]
    pop ax
    mov byte [cs:idleLock], 0
    jmp near pgPass
%endif
; Feedback is advanced by the clock after restoring the screen, even
; after FIN or loss of the packet vector. Never wait for a note here.
pfYes:
    cmp byte [pfAT], 1
    jne short pfSilent
    mov si, toneYes
    jmp short pfSpeak
pfNo:
    mov si, toneNo
pfSpeak:
    mov ax, [lanTicks]
    mov [pfLast], ax
    mov byte [pfCue], 1
pfSound:
    call popGate
    mov [toneBusy], al
    mov [toneSeq], si
    xor ax, ax
    mov [toneNext], ax
    mov [dlgElapsed], ax
    jmp near toneStep
pfAudioTick:
    cmp byte [pfCue], 0
    je short pfSilent
    mov ax, [lanTicks]
    sub ax, [pfLast]
    cmp ax, 16
    jae short pfSilence
    mov bx, 11
    mul bx
    shr ax, 1
    mov [dlgElapsed], ax
    call toneStep
    cmp word [toneSeq], 0
    jne short pfSilent
pfSilence:
    mov byte [pfCue], 0
    mov word [toneSeq], 0
    jmp near toneStop
pfSilent:
    ret
; IRQ-only path for unambiguous legacy linear text. Never infer a wider
; aperture without a BIOS adapter query. A foreground visit can still
; run the complete vtPrepare path for every other supported layout.
pfBDAStart:
    cmp byte [pfAT], 1
    je short pfATPath
    ret
pfATPath:
    cmp word [ltOld+2], 0
%ifdef APP170G
    je short pgNoKeyboard
    call pfBDAProbe
    jb short pgNoKeyboard
    jmp near pfStart
pgNoKeyboard:
    ret
; DS=CS. Validate classic mode/page using the BDA only. CF=0 returns
; a complete tdSource. Both exits restore ES=CS. No popup or BIOS.
pfBDAProbe:
%ifdef OPT190F
    ; First consent always requires a standard 25-row stride. Never
    ; inherit the previous session's enhanced-adapter aperture.
    mov cx, 25
    jmp near vgReadBDA
%else
    mov word [tdSource+8], 0
%endif
%else
    je short pfDefer
%endif
%ifdef OPT190F
%else
    mov ax, 0x40
    mov es, ax
    mov di, 73
    mov al, [es:di]
    mov ah, [es:di+25]
    cmp ah, 7
    ja short pfDefer
    mov [tdSource], ax
    mov bx, 16384
    mov cx, 40
    mov dx, 2048
    cmp al, 1
    jbe short pfClassic
    mov cl, 80
    mov dh, 16
    cmp al, 3
    jbe short pfClassic
    cmp al, 7
    jne short pfDefer
    mov bh, 16
pfClassic:
    cmp cx, [es:di+1]
    jne short pfDefer
    cmp dx, [es:di+3]
    jne short pfDefer
    mov al, [es:di+59]
    or al, al
    je short pfRows
    cmp al, 24
    jne short pfDefer
pfRows:
    mov [vtLast], al
    mov [vtSize], dx
    mov ch, 25
    mov [tdWidth], cx
    mov [tdSource+6], bx
    mov al, ah
    xor ah, ah
    mul word [vtSize]
    mov [tdOrigin], ax
    add ax, [vtSize]
    cmp ax, bx
    ja short pfDefer
    call pfCheck
    jne short pfDefer
    mov word [tdSource+8], 1
    push cs
    pop es
%ifdef APP170G
    clc
    ret
pfDefer:
    stc
%else
    jmp short pfStart
pfDefer:
%endif
    push cs
    pop es
    ret
%endif
pfStart:
    call pfSilence
    ; Only vwPrompt after vtPrepare and the full WAIT acknowledgement.
    cmp byte [tcpState], 6
    jne short pfRefuse
    cmp byte [vwState], 1
    jne short pfRefuse
    cmp byte [psState], 0
    jne short pfRefuse
    cmp byte [wsKeyText], 0
    je short pfRefuse
    cmp byte [leState], 0
    jne short pfRefuse
    cmp word [leOld+2], 0
    jne short pfRefuse
%ifdef OPT190F
    call rbBdaKeys
%else
    mov ax, 0x40
    mov es, ax
    mov ax, [es:26]
    cmp ax, [es:28]
%endif
    push cs
    pop es
    jne short pfRefuse
    cmp byte [ltIRQ], 0
    jne short pfKeyboardOK
    mov ah, 1
    call ldKey
    jne short pfRefuse
pfKeyboardOK:
    mov bx, [ovWorkspace]
%ifdef APP190
    ; Reserve the tail only between the WAIT acknowledgement and
    ; final consent. Never overlap a transfer, scan or retransmission.
    cmp bx, pfArena
    jne short pfRefuse
    cmp word [residentCount], kvmStoreEnd
    jb short pfRefuse
    mov al, [umMode]
    or al, [ntActive]
    jne short pfRefuse
    cmp word [ntSource], 0
    jne short pfRefuse
    cmp word [tcpCtlUsed], 0
    je short pfPlace
%else
    cmp bx, tcpStore+1536
    jb short pfRefuse
    cmp bx, [lanStackTop]
    jb short pfRefuse
    mov ax, bx
    add ax, 848
    jb short pfRefuse
    cmp ax, [residentCount]
    je short pfPlace
%endif
pfRefuse:
    jmp near vwDecline
pfPlace:
    ; +0..15 descriptor, +16..421 expected, +422..827 background.
    ; vtPrepare has already checked a 40/80-column linear text page.
    mov word [bx], 1
    mov ax, 0xb800
    cmp byte [tdSource], 7
    jne short pfColor
    mov ah, 0xb0
pfColor:
    mov [bx+2], ax
    mov ax, [tdOrigin]
    mov [bx+4], ax
    mov ax, [tdSource+6]
    mov [bx+6], ax
    mov ax, [tdWidth]
    mov [bx+10], ax
    xor ah, ah
    add ax, ax
    mov [bx+8], ax
    mov ax, [tdWidth]
    sub ax, 0x061c
    shr al, 1
    shr ah, 1
    mov [bx+12], ax
    mov word [bx+14], 0x071d
%ifdef APP170G
    call pgInstall
    jb short pfNoPanel
    mov word [vwApproved], 0
    mov ax, 0x0ff0
    call psStep
    mov ax, [lanTicks]
    mov [pfLast], ax
    ret
pgShow:
    ; Re-arming requires 22 fresh visible ticks. Never renew psSince.
    mov ax, [lanTicks]
    mov [popUnlock], ax
    sub ax, [psSince]
    mov bx, 11
    mul bx
    mov bl, 200
    div bl
    mov ah, 30
    sub ah, al
    mov [pfSeconds], ah
    mov byte [pfArmed], 0
%else
    mov word [pfSeconds], 30
%endif
    mov byte [pfNextRow], 0
    mov byte [popArmed], 0
    call pfRender
    jb short pfNoPanel
    call pfCheck
    jne short pfNoPanel
    xor dl, dl
    call pfBlit
    jb short pfNoPanel
%ifdef APP170G
    ; A nested video writer can invalidate an in-progress paint.
    mov byte [pfActive], 1
    cmp word [pgHold], 0
    jne short pfRefuseLate
%else
    mov word [vwApproved], 0
    mov ax, 0x0ff0
    call psStep
    mov ax, [lanTicks]
    mov [pfLast], ax
    mov byte [pfActive], 1
%endif
    call leOpen
    cmp byte [leState], 1
    jne short pfRefuseLate
    mov si, toneRequest
    jmp near pfSound
pfNoPanel:
    call pfWipe
pfRefuseLate:
    jmp near vwDecline

; Service a popup even with a partial WebSocket control frame. A timer
; visit may merge or restore known VRAM, but never enter a video BIOS.
pfService:
%ifdef APP170G
    call pgOwner
    jne short pfReject
    cmp byte [pgRisk], 0
    jne short pfReject
%endif
    cmp byte [psState], 0
    je short pfReject
    call pfCheck
    jne short pfReject
    mov ax, 0x0f00
    call psStep
    cmp al, 5
    ja short pfReject
    or al, al
    je short pfReject
    cmp al, 5
    jne short pfRefresh
    cmp byte [pfSent], 0
    jne short pfWaitMore
    cmp byte [tcpState], 6
    jne short pfWaitMore
    cmp word [tcpCtlUsed], 0
    jne short pfWaitMore
    cmp word [vwWindow], 186
    jb short pfWaitMore
    jmp near pfConfirm
pfRefresh:
    mov ax, [lanTicks]
    cmp ax, [pfLast]
    je short pfWaitMore
    mov [pfLast], ax
%ifdef APP170G
    cmp byte [pfActive], 2
    jne short pgVisible
    jmp near pgSample
pgVisible:
%endif
    call pfUpdate
    jb short pfReject
pfWaitMore:
    mov bx, tcpState
    cmp byte [bx], 6
    je short pfWaitReturn
    jmp near pfNormalTCP
pfWaitReturn:
    ret
pfReject:
    call pfAbort
    call pfNo
    cmp byte [pfSent], 0
    jne short pfReset
    cmp byte [tcpState], 6
    jne short pfReset
    cmp word [tcpCtlUsed], 0
    jne short pfReset
    jmp near vwDecline
pfReset:
    jmp near tcpInvalid

pfConfirm:
    call pfVerify
    jb short pfReject
    call pfClose
    cmp byte [vwVote], 2
    jne short pfFailed
    call pfVerify
    jb short pfFailed
%ifdef APP181
    cmp byte [skLive], 1
    je short pfFresh
%endif
    cmp byte [leaseState], 0
    je short pfFresh
    call ltLeaseValid
    jb short pfFresh
    mov al, 0xf2
    call psStep
    jmp near tcpForget
pfFresh:
    mov ax, 0x1ff1
    call psStep
    cmp al, 0x80
    jne short pfFailed
    mov byte [vwApproved], 1
    jmp near vwAccept
pfFailed:
    mov al, 0xf2
    call psStep
    call pfNo
    jmp near vwDecline

pfVerify:
%ifdef OPT190F
    call rbBdaKeys
%else
    mov ax, 0x40
    mov es, ax
    mov ax, [es:26]
    cmp ax, [es:28]
%endif
    push cs
    pop es
    jne short pfUnverified
    cmp byte [ltIRQ], 0
    jne short pfLocalOnly
    jmp near vtSame
pfLocalOnly:
    call pfCheck
    jne short pfUnverified
    clc
    ret
pfUnverified:
    stc
    ret

; Both peer closure and local cancellation must release all temporary state.
pfAbort:
    cmp byte [pfActive], 0
    je short pfBack
    call pfClose
    mov al, 0xf2
    call psStep
pfBack:
    ret

pfClose:
    push cs
    pop es
    call toneStop
    mov word [toneSeq], 0
    mov byte [vwVote], 2
%ifdef APP170G
    cmp byte [pfActive], 2
    jne short pgPainted
    mov byte [vwVote], 0
    jmp short pfRetire
pgPainted:
%endif
    ; Restore only the original page. A changed video mode or geometry
    ; invalidates the mapping. A page-only flip never grants approval.
    call pfCheck
    je short pfDoRestore
    mov byte [vwVote], 0
    call pfOldPage
    jne short pfRetire
pfDoRestore:
    mov dl, 2
    call pfBlit
pfRetire:
    call leClose
%ifdef APP170G
    call pgRemove
%endif
    mov byte [pfActive], 0
pfWipe:
    push cs
    pop es
    mov di, [ovWorkspace]
    xor ax, ax
    mov cx, 424
    cld
    rep stosw
    ret

%ifdef APP170G
; While hidden, compare the future top border with its previous sample.
; Only the 28 opaque words are read, seven per protected video window.
; This can defer an already running VRAM scroll. It cannot predict one.
pgSample:
    mov si, [ovWorkspace]
    mov es, [si+2]
    mov al, [si+13]
    xor ah, ah
    mul word [si+8]
    add ax, [si+4]
    mov di, ax
    mov al, [si+12]
    xor ah, ah
    add ax, ax
    add di, ax
    add si, 16
    mov dx, 0x0400
pgCompare:
    pushf
    cli
    call pfValid
    jne short pgInvalid
    mov cx, 7
pgWord:
    mov ax, [es:di]
    cmp ax, [si]
    je short pgEqual
    mov [si], ax
    inc dl
pgEqual:
    add si, 2
    add di, 2
    loop pgWord
    popf
    dec dh
    jne short pgCompare
    push cs
    pop es
    or dl, dl
    je short pgQuiet
    mov byte [pgHold], 4
    jmp near pfWaitMore
pgInvalid:
    popf
    push cs
    pop es
    jmp near pfReject
pgQuiet:
    dec byte [pgHold]
    jne short pgStill
    cmp byte [tcpState], 6
    jne short pgAgain
    cmp word [tcpCtlUsed], 0
    jne short pgAgain
    cmp byte [pfSent], 0
    jne short pgAgain
    cmp word [vwWindow], 186
    jb short pgAgain
    jmp near pgShow
pgAgain:
    inc byte [pgHold]
pgStill:
    jmp near pfWaitMore
%endif

; Revalidate the BDA inside each short protected VRAM window. No
; BIOS or port access. ZF set only for the original mode and page.
pfValid:
pfCheck:
    push ax
    push es
    mov ax, 0x40
    mov es, ax
    mov al, [es:73]
    mov ah, [es:98]
    cmp ax, [tdSource]
    jne short pfMoved
    mov ax, [es:78]
    cmp ax, [tdOrigin]
    jne short pfMoved
pfGeometry:
    mov al, [tdWidth]
    xor ah, ah
    cmp ax, [es:74]
    jne short pfMoved
    mov ax, [vtSize]
    cmp ax, [es:76]
    jne short pfMoved
    mov al, [vtLast]
    cmp al, [es:132]
    jne short pfMoved
    test byte [es:101], 2
    jne short pfMoved
    mov ax, 0x3d4
    cmp byte [tdSource], 7
    jne short pfCRTPort
    mov al, 0xb4
pfCRTPort:
    cmp ax, [es:99]
pfMoved:
    pop es
    pop ax
    ret
pfOldPage:
    push ax
    push es
    mov ax, 0x40
    mov es, ax
    mov al, [es:98]
    cmp al, 7
    ja short pfMappingLost
    cmp al, [tdSource+1]
    je short pfMappingLost
    xor ah, ah
    push dx
    mul word [vtSize]
    or dx, dx
    pop dx
    jne short pfMappingLost
    cmp ax, [es:78]
    jne short pfMoved
    add ax, [vtSize]
    jb short pfMappingLost
    cmp ax, [tdSource+6]
    ja short pfMappingLost
    mov al, [tdSource]
    cmp al, [es:73]
    je short pfGeometry
pfMappingLost:
    or al, 1
    jmp short pfMoved

; Serialize only the local state and clock snapshot against INT 15h.
; An Esc event can zero psSince at any point outside this very short span.
pfUpdate:
    pushf
    cli
    mov ax, [lanTicks]
    mov dx, [lanTicks+2]
    sub ax, [psSince]
    sbb dx, [psSince+2]
    mov cl, [psState]
    popf
    or dx, dx
    jne short pfUpdateFail
    cmp ax, 546
    jae short pfUpdateFail
    or cl, cl
    je short pfUpdateFail
    mov bx, 11
    mul bx
    shr ax, 1
    mov [dlgElapsed], ax
    call toneStep
    mov ax, [dlgElapsed]
    mov bl, 100
    div bl
    mov ah, 30
    sub ah, al
    mov al, ah
    ; Always merge the old words first. Prioritize the newly armed F10
    ; row, then countdown changes, otherwise rotate through the rows.
    mov dx, 0x0104
%ifdef APP170G
    mov bx, [lanTicks]
    sub bx, [popUnlock]
    cmp bx, 22
    jb short pfSecondsCheck
%endif
    cmp byte [psState], 2
    jne short pfSecondsCheck
    cmp byte [popArmed], 0
    je short pfSelected
pfSecondsCheck:
    inc dl
    cmp al, [pfSeconds]
    jne short pfSelected
    xor dh, dh
    mov dl, [pfNextRow]
    inc byte [pfNextRow]
    cmp dl, 6
    jne short pfSelected
    mov byte [pfNextRow], 0
pfSelected:
    mov bp, dx
    push ax
    call pfMerge
    pop ax
    jb short pfUpdateFail
    test bp, 256
    je short pfUpdated
    call pfPublish
    jb short pfUpdateFail
pfUpdated:
    push cs
    pop es
    cmp byte [psState], 0
    je short pfUpdateFail
    clc
    ret
pfUpdateFail:
    push cs
    pop es
    stc
    ret

; BP carries the chosen row in its low byte, AL remaining seconds.
; DX points at the expected row. Publish only the changed label/digits.
pfPublish:
    mov bx, dx
    mov cl, al
    mov ax, bp
    add al, [si+13]
    xor ah, ah
    mul word [si+8]
    add di, ax
    mov al, [si+12]
    xor ah, ah
    add ax, ax
    add di, ax
    cmp bp, 0x0104
    je short pfButton
    add di, 34
    add bx, 34
    pushf
    cli
    call pfValid
    jne short pfPanelMoved
    mov [pfSeconds], cl
    mov al, cl
    aam
    add ax, 0x3030
    mov [bx], ah
    mov [es:di], ah
    mov [bx+2], al
    mov [es:di+2], al
    popf
    clc
    ret
pfPanelMoved:
    popf
    stc
    ret
pfButton:
    cmp byte [psState], 2
    jne short pfButtonDone
    mov si, puAllow
    mov ah, 0x2f
    cmp byte [tdSource], 7
    jne short pfButtonColor
    mov ah, 0x70
pfButtonColor:
    xor dh, dh
pfBackWait:
    mov cx, 15
    mov dl, 8
pfLetters:
    pushf
    cli
    or dh, dh
    jne short pfLetterCheck
    cmp byte [psState], 2
    jne short pfRollback
pfLetterCheck:
    call pfValid
    jne short pfPanelMoved
pfLetterBlock:
    lodsb
    mov [bx], ax
    stosw
    add bx, 2
    dec cx
    cmp cl, dl
    jne short pfLetterBlock
    or cl, cl
    je short pfLabelDone
    popf
    mov dl, 1
    cmp cl, 8
    je short pfLetters
    dec dl
    jmp short pfLetters
pfLabelDone:
    ; Publish the grant key atomically with the final word. A press
    ; during the first two blocks counts as early and rolls back.
    or dh, dh
    jne short pfLabelExit
    mov byte [popArmed], 1
pfLabelExit:
    popf
pfButtonDone:
    clc
    ret
pfRollback:
    popf
    ; Roll back only words already published (zero, seven or fourteen).
    mov ax, 15
    sub ax, cx
    je short pfButtonDone
    mov cx, ax
    add ax, ax
    sub bx, ax
    sub di, ax
    mov si, puWait
    mov ah, 0x4e
    cmp byte [tdSource], 7
    jne short pfWaitColor
    mov ah, 0x70
pfWaitColor:
    mov dx, 0x0100
    cmp cl, 7
    je short pfLetters
    mov dl, 7
    jmp short pfLetters

pfRender:
    mov di, [ovWorkspace]
    add di, 16
    mov cx, 406
    mov dl, [rmDesk]
    add dl, [rkMode]
    mov ax, [pfSeconds]
    cmp byte [tdSource], 7
    jne short pfDraw
    or ah, 2
pfDraw:
    jmp near puRender

; Merge a single line. Exclude the two corners outside the shadow.
pfMerge:
    mov si, [ovWorkspace]
    mov ax, [si+12]
    push ax
    add ah, dl
    mov cx, 0x011d
    or dl, dl
    je short pfShort
    cmp dl, 6
    jne short pfSpan
    inc al
pfShort:
    dec cl
pfSpan:
    mov [si+12], ax
    mov [si+14], cx
    mov al, 58
    mul dl
    cmp ax, 348
    jne short pfOffset
    inc ax
    inc ax
pfOffset:
    add ax, si
    add ax, 16
    mov dx, ax
    mov bx, ax
    add bx, 406
    xor ch, ch
    add cx, cx
    mov ax, 1
    mov es, [si+2]
    mov di, [si+4]
    call ovMerge
    pop ax
    mov [si+12], ax
    mov word [si+14], 0x071d
    ret

; DL=0 initial save and paint, DL=2 final restore.
; A last-moment write from the foreground application wins over our save.
pfBlit:
    mov word [pfLast], 0
pfReblit:
    mov si, [ovWorkspace]
    mov es, [si+2]
    push dx
    mov al, [si+13]
    xor ah, ah
    mul word [si+8]
    add ax, [si+4]
    mov di, ax
    xor ax, ax
    mov al, [si+12]
    add ax, ax
    add di, ax
    mov bp, [si+8]
    sub bp, 58
    add si, 16
    mov bx, si
    add bx, 406
    pop dx
    mov dh, 7
pfRow:
    mov cx, 29
    cmp dh, 1
    jne short pfWindow
    call pfSkip
    dec cx
pfWindow:
    pushf
    cli
    ; A page flip during initial paint may leave just a prefix to
    ; restore. Never inspect or repaint the untouched suffix.
    cmp si, [pfLast]
    je short pfBlitAbort
    call pfValid
    je short pfCell
    mov byte [vwVote], 0
    cmp dl, 2
    jne short pfBlitAbort
    call pfOldPage
    jne short pfBlitAbort
pfCell:
    ; The top right corner is transparent. Exclude it once per row,
    ; outside the 8086 word loops, retaining the same group boundaries.
    cmp dh, 7
    jne short pfCovered
    cmp cl, 8
    jne short pfCovered
    dec cx
pfCovered:
    or dl, dl
    jne short pfRestore
pfPaint:
    mov ax, [es:di]
    mov [bx], ax
    movsw
    add bx, 2
    dec cx
    test cl, 7
    jne short pfPaint
    jmp short pfEndGroup
pfRestore:
    lodsw
    cmp ax, [es:di]
    jne short pfDirty
    mov ax, [bx]
    mov [es:di], ax
    cmp ax, [es:di]
    je short pfNext
pfDirty:
    mov byte [vwVote], 0
pfNext:
    add di, 2
    add bx, 2
    dec cx
    test cl, 7
    jne short pfRestore
pfEndGroup:
    popf
    or cx, cx
    jne short pfWindow
    cmp dh, 7
    jne short pfAdvance
    call pfSkip
pfAdvance:
    add di, bp
    dec dh
    jne short pfRow
    push cs
    pop es
    clc
    ret
pfBlitAbort:
    popf
    or dl, dl
    jne short pfBlitFail
    mov [pfLast], si
    mov dl, 2
    jmp near pfReblit
pfBlitFail:
    push cs
    pop es
    stc
    ret
pfSkip:
    add di, 2
    add si, 2
    add bx, 2
    ret
%endif
