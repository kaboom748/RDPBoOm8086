; Local audio-only demo. No video output, new vectors or background input.
; Read just the low two speaker control bits. The caller checks ZF or AL.
popGate:
    mov dx, 0x61
    in al, dx
    and al, 3
    ret

; Return carry clear only for a complete pair of F10 events. A BIOS key
; event has no key-up bit, so require a quiet period longer than normal
; PC typematic delays. An early repeat cancels the pending first press.
; popUnlock holds the earliest eligible tick, initially 22. After a
; first press, accept the second 22 to 72 ticks later, inclusive.
popPair:
    cmp ax, 0x4400
    jne short popForget
    mov ax, [popTicks]
%ifdef FULL170
    sub ax, [popUnlock]
%else
    cmp ax, [popUnlock]
%endif
    jb short popEarly
    cmp word [toneSeq], 0
    jne short popEarly
    cmp byte [popArmed], 0
    je short popFirst
%ifdef FULL170
    cmp ax, 50
%else
    mov dx, ax
    sub dx, [popUnlock]
    cmp dx, 50
%endif
    ja short popFirst
    clc
    ret
popFirst:
    mov byte [popArmed], 1
    jmp short popDelay
popEarly:
    mov byte [popArmed], 0
%ifdef FULL170
popDelay:
    mov ax, [popTicks]
    add ax, 22
%else
popDelay:
    add ax, 22
%endif
    mov [popUnlock], ax
    stc
    ret
popForget:
    mov byte [popArmed], 0
    stc
    ret

; Classify graphics before asking the text BIOS for any geometry.
; Never let bad text geometry start an invisible prompt.
popSelect:
    mov ah, 15
    int 0x10
    and al, 127
    cmp al, 4
    jb short popClassic
%ifdef FULL170
    cmp al, 7
    jb short popKnown
%else
    cmp al, 6
    jbe short popKnown
    cmp al, 7
%endif
    je short popHerc
    cmp al, 10
    jbe short popKnown
    cmp al, 13
    jb short popVbe
    cmp al, 19
    ja short popVbe
popKnown:
    mov byte [popAudio], 1
    clc
    ret
%ifdef FULL155
popHerc:
    call popHercCheck
%else
popHerc:
    push es
    mov ax, 0x40
    mov es, ax
    mov al, [es:101]
    pop es
    and al, 2
%endif
    jne short popKnown
popClassic:
    jmp near textMode

; Require a successful current-mode query and a fresh, supported
; graphics descriptor. Some graphics BIOSes report no text columns.
popVbe:
    push es
    push bp
%ifdef NET142
    call popVbeQuery
    ; If the BIOS lacks 4F03h, the workspace is still untouched.
    jb short popVbeExit
%else
    mov ax, 0x4f03
    int 0x10
    cmp ax, 0x004f
    je short popVbeMode
    pop bp
    pop es
    stc
    ret
popVbeMode:
    and bx, 0x3fff
    call popClearInfo
    mov cx, bx
    mov di, vbeInfo
    mov ax, 0x4f01
    int 0x10
    cmp ax, 0x004f
%endif
    jne short popVbeBad
%ifdef FULL155
    mov al, [si]
    and al, 0x11
    cmp al, 1
    je short popVbeText
    cmp al, 0x11
    jne short popVbeBad
    cmp word [si+18], 0
    je short popVbeBad
    cmp word [si+20], 0
    je short popVbeBad
    cmp byte [si+25], 0
    je short popVbeBad
    mov al, [si+27]
%else
    mov al, [vbeInfo]
    and al, 0x11
    cmp al, 1
    je short popVbeText
    cmp al, 0x11
    jne short popVbeBad
    cmp word [vbeInfo+18], 0
    je short popVbeBad
    cmp word [vbeInfo+20], 0
    je short popVbeBad
    cmp byte [vbeInfo+25], 0
    je short popVbeBad
    mov al, [vbeInfo+27]
%endif
%ifdef FULL170
    dec ax
    cmp al, 6
    ja short popVbeBad
%else
    cmp al, 1
    jb short popVbeBad
    cmp al, 7
    ja short popVbeBad
%endif
    call popClearInfo
    pop bp
    pop es
    jmp short popKnown
popVbeText:
    ; Revalidate page, width and character services with the text path.
    call textMode
    jae short popVbeExit
popVbeBad:
    call popClearInfo
    stc
popVbeExit:
    pop bp
    pop es
    ret
%ifdef NET142
; For both graphics and text, use the current mode without flag bits.
; CF set means no current mode. ZF set means a complete descriptor.
; Preserve the masked mode in BX even if 4F01h overwrites it.
popVbeQuery:
    mov ax, 0x4f03
    int 0x10
    cmp ax, 0x004f
    jne short popNoMode
    and bx, 0x3fff
    call popClearInfo
    mov cx, bx
    mov di, vbeInfo
    mov ax, 0x4f01
    push bx
    int 0x10
%ifdef FULL155
    pop bx
    mov si, vbeInfo
    cmp ax, 0x004f
%else
    pop bx
    cmp ax, 0x004f
%endif
    clc
    ret
popNoMode:
    stc
    ret
%endif
%ifdef FULL155
popHercCheck:
    push es
    mov ax, 0x40
    mov es, ax
    mov al, [es:101]
    pop es
    and al, 2
    ret
popClearInfo:
%else
popClearInfo:
%endif
%ifdef FULL155
    mov cx, 128
popClearWords:
    push cs
    pop es
    mov di, vbeInfo
    xor ax, ax
%else
    push cs
    pop es
    mov di, vbeInfo
    mov cx, 128
    xor ax, ax
%endif
    cld
    rep stosw
    ret
