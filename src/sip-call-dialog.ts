import { LitElement, html, css } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { sipCore, CALLSTATE, AUDIO_DEVICE_KIND } from "./sip-core";
import { AudioVisualizer } from "./audio-visualizer";

interface Extension {
    name: string;
    extension: string;
    camera_entity: string | null;
}

enum ButtonType {
    SERVICE_CALL = "service_call",
    DTMF = "dtmf"
}

interface Button {
    label: string;
    icon: string;
    type: ButtonType;
    data: any;
}

interface PopupConfig {
    buttons: Button[];
    extensions: { [key: string]: Extension };
    large: boolean | undefined;
    auto_open: boolean;
    hide_header_button?: boolean;
    dark_mode?: boolean;
}

@customElement("sip-call-dialog")
class SIPCallDialog extends LitElement {
    @property()
    public open = false;

    @property()
    public configuratorOpen = false;

    @state()
    private outputDevices: MediaDeviceInfo[] = [];

    @state()
    private inputDevices: MediaDeviceInfo[] = [];

    @property()
    public hass = sipCore.hass;

    @property()
    public config = sipCore.config.popup_config as PopupConfig;

    @state()
    private audioVisualizer: AudioVisualizer | undefined;

    @state()
    private buttonListenerActive = false;

    @state()
    private currentCamera: string = "";

    @state()
    private expanded: boolean | null = null;

    private closeTimer: number | undefined;

    constructor() {
        super();
        this.setupButton();

        // bind openPopup and closePopup to this instance
        this.openPopup = this.openPopup.bind(this);
        this.closePopup = this.closePopup.bind(this);
    }

    static get styles() {
        return css`
            ha-icon[slot="meta"] {
                width: 18px;
                height: 18px;
            }

            ha-icon {
                display: flex;
                align-items: center;
                justify-content: center;
            }

            #audioVisualizer {
                min-height: 10em;
                white-space: nowrap;
                align-items: center;
                display: flex;
                justify-content: center;
                padding-top: 2em;
            }

            #audioVisualizer div {
                display: inline-block;
                width: 3px;
                height: 100px;
                margin: 0 7px;
                background: currentColor;
                transform: scaleY(0.5);
                opacity: 0.25;
            }

            ha-dialog {
                --dialog-content-padding: 0;
                --mdc-dialog-min-width: 600px;
            }

            ha-dialog[dark] {
                color-scheme: dark;
                --ha-dialog-surface-background: #111318;
                --mdc-theme-surface: #111318;
                --primary-background-color: #111318;
                --card-background-color: #191c22;
                --secondary-background-color: #292d35;
                --primary-text-color: #f4f5f7;
                --secondary-text-color: #b6bbc5;
                --divider-color: rgba(255, 255, 255, 0.12);
            }

            ha-dialog[large] {
                --dialog-content-padding: 0;
                --mdc-dialog-min-width: 90vw;
                --mdc-dialog-max-width: 90vw;
                --mdc-dialog-max-height: 90vh;
            }

            ha-camera-stream {
                height: 100%;
                width: 100%;
                display: block;
            }

            webrtc-camera {
                height: 100%;
                width: 100%;
                display: block;
            }

            webrtc-camera video {
                width: 100%;
                height: 100%;
            }

            #remoteVideo {
                height: 100%;
                width: 100%;
            }

            @media (max-width: 600px), (max-height: 600px) {
                ha-dialog {
                    --dialog-surface-margin-top: 0px;
                    --mdc-dialog-min-width: calc(100vw - env(safe-area-inset-right) - env(safe-area-inset-left));
                    --mdc-dialog-max-width: calc(100vw - env(safe-area-inset-right) - env(safe-area-inset-left));
                    --mdc-dialog-min-height: 100%;
                    --mdc-dialog-max-height: 100%;
                    --vertical-align-dialog: flex-end;
                    --ha-dialog-border-radius: 0;
                }
            }

            .accept-button {
                color: var(--label-badge-green);
            }

            .deny-button {
                color: var(--label-badge-red);
            }

            .control-button {
                display: flex;
                width: 88px;
                height: 88px;
                min-height: 88px;
                padding: 10px;
                flex-direction: column;
                align-items: center;
                justify-content: center;
                gap: 0;
                border: 0;
                border-radius: 20px;
                color: var(--primary-text-color);
                background: var(--secondary-background-color);
                font: inherit;
                cursor: pointer;
                touch-action: manipulation;
                -webkit-tap-highlight-color: transparent;
                transition: transform 120ms ease, filter 120ms ease;
            }

            .control-button ha-icon {
                --mdc-icon-size: 40px;
                width: 40px;
                height: 40px;
            }

            .control-button:active {
                transform: scale(0.96);
                filter: brightness(0.92);
            }

            .control-button:disabled {
                cursor: not-allowed;
                opacity: 0.45;
            }

            .control-button:focus-visible {
                outline: 3px solid var(--primary-color);
                outline-offset: 3px;
            }

            .answer-button {
                background: var(--success-color, var(--label-badge-green));
                color: white;
            }

            .key-button {
                background: #f2b84b;
                color: #201704;
                box-shadow: 0 3px 12px rgba(242, 184, 75, 0.38);
            }

            .key-button ha-icon {
                --mdc-icon-size: 46px;
                width: 46px;
                height: 46px;
            }

            .end-call-button {
                background: var(--error-color, var(--label-badge-red));
                color: white;
            }

            .row {
                display: flex;
                flex-direction: row;
                justify-content: space-between;
            }

            .bottom-row {
                display: flex;
                justify-content: space-between;
                align-items: center;
                gap: 20px;
                padding: 16px 24px;
                border-top: 1px solid var(--divider-color);
                background: var(--card-background-color, var(--primary-background-color));
            }

            .control-group {
                display: flex;
                align-items: center;
                justify-content: center;
                gap: 12px;
            }

            .content {
                display: flex;
                justify-content: center;
                align-items: center;
                min-height: 300px;
                height: min(56.25vw, calc(100vh - 330px));
                max-height: 760px;
                aspect-ratio: 16 / 9;
                width: 100%;
                overflow: hidden;
            }

            .content > video,
            .content > ha-camera-stream,
            .content > webrtc-camera {
                min-width: 0;
                min-height: 0;
                max-width: 100%;
                max-height: 100%;
                object-fit: contain;
            }

            @media (max-width: 700px) {
                .bottom-row {
                    flex-wrap: wrap;
                    justify-content: space-around;
                    gap: 8px;
                    padding: 12px;
                }

                .action-group {
                    order: 3;
                    width: 100%;
                }

                .control-button {
                    width: 88px;
                    height: 88px;
                    min-height: 88px;
                    padding: 8px;
                    border-radius: 16px;
                }

                .control-button ha-icon {
                    --mdc-icon-size: 30px;
                    width: 30px;
                    height: 30px;
                }

            }

            @media (max-height: 600px) {
                .content {
                    min-height: 180px;
                    height: calc(100vh - 250px);
                }
            }

            .form {
                display: flex;
                flex-direction: column;
                padding: 16px;
            }

            ha-select {
                margin: 8px 0;
            }
        `;
    }

    updateHandler = (event: any) => {
        this.requestUpdate();

        if (sipCore.remoteVideoStream !== null) {
            const videoElement = this.renderRoot.querySelector("#remoteVideo") as HTMLVideoElement;
            if (videoElement && videoElement.srcObject !== sipCore.remoteVideoStream) {
                videoElement.srcObject = sipCore.remoteVideoStream;
                videoElement.play();
            }
        } else {
            const videoElement = this.renderRoot.querySelector("#remoteVideo") as HTMLVideoElement;
            if (videoElement) {
                videoElement.srcObject = null;
                videoElement.pause();
            }
        }
        this.updateButtonState();
        this.updateWebRTCCamera();
    };

    updateWebRTCCamera() {
        const element = this.renderRoot.querySelector('webrtc-camera') as any;
        if (element && this.currentCamera) {
            if (!element.config || element.config.entity !== this.currentCamera) {
                element.setConfig({
                    entity: this.currentCamera,
                    muted: true,
                    ui: false, // Disable custom UI buttons
                });
                element.hass = this.hass;
                // Disable native video controls
                if (element.video) {
                    element.video.controls = false;
                }
                // Trigger connection
                if (element.onconnect) {
                    element.onconnect();
                }
            }
        }
    }

    connectedCallback() {
        super.connectedCallback();
        window.addEventListener("sipcore-update", this.updateHandler);

        if (this.config.auto_open !== false) {
            window.addEventListener("sipcore-call-started", this.openPopup);
            window.addEventListener("sipcore-call-ended", this.handleCallEnded);
        } else {
            window.addEventListener("sipcore-call-started", this.updateHandler);
            window.addEventListener("sipcore-call-ended", this.handleCallEnded);
        }
    }

    disconnectedCallback() {
        super.disconnectedCallback();
        window.removeEventListener("sipcore-update", this.updateHandler);

        if (this.config.auto_open !== false) {
            window.removeEventListener("sipcore-call-started", this.openPopup);
            window.removeEventListener("sipcore-call-ended", this.handleCallEnded);
        } else {
            window.removeEventListener("sipcore-call-started", this.updateHandler);
            window.removeEventListener("sipcore-call-ended", this.handleCallEnded);
        }
        this.clearCloseTimer();
    }

    openPopup() {
        this.clearCloseTimer();
        this.open = true;
        this.requestUpdate();
    }

    closePopup() {
        this.clearCloseTimer();
        this.open = false;
        this.requestUpdate();
    }

    private clearCloseTimer() {
        if (this.closeTimer !== undefined) {
            window.clearTimeout(this.closeTimer);
            this.closeTimer = undefined;
        }
    }

    private handleCallEnded = (event: Event) => {
        this.updateHandler(event);
        this.clearCloseTimer();
        if (!this.open) return;

        this.closeTimer = window.setTimeout(() => {
            this.closeTimer = undefined;
            // A new call may have arrived while the grace period was running.
            if (sipCore.RTCSession === null) this.closePopup();
        }, 15000);
    };

    private async endCallAndClose() {
        const session = sipCore.RTCSession;
        if (!session) {
            this.closePopup();
            return;
        }

        let timeout: number | undefined;
        const onCallEnded = () => {
            if (timeout !== undefined) window.clearTimeout(timeout);
            this.closePopup();
        };

        window.addEventListener("sipcore-call-ended", onCallEnded, { once: true });
        timeout = window.setTimeout(() => {
            window.removeEventListener("sipcore-call-ended", onCallEnded);
            if (sipCore.RTCSession !== session) {
                this.closePopup();
            } else {
                console.error("SIP Core: hangup was not confirmed; leaving the call popup open.");
                this.requestUpdate();
            }
        }, 5000);

        try {
            await sipCore.endCall();
        } catch (error) {
            window.clearTimeout(timeout);
            window.removeEventListener("sipcore-call-ended", onCallEnded);
            console.error("SIP Core: could not end the call.", error);
            this.requestUpdate();
        }
    }

    renderCameraStream(camera: string) {
        // Store camera for updates
        this.currentCamera = camera;

        // Check if WebRTC Camera component is available for low-latency streaming
        const hasWebRTC = customElements.get('webrtc-camera');

        if (hasWebRTC) {
            // Use WebRTC for low-latency streaming
            // Schedule configuration after render
            requestAnimationFrame(() => this.updateWebRTCCamera());

            return html`<webrtc-camera></webrtc-camera>`;
        } else {
            // Fall back to standard Home Assistant camera stream (higher latency)
            return html`
                <ha-camera-stream
                    allow-exoplayer
                    muted
                    .hass=${this.hass}
                    .stateObj=${this.hass.states[camera]}
                ></ha-camera-stream>
            `;
        }
    }

    render() {
        let camera: string = "";
        let statusText;
        let phoneIcon: string;
        const dialogThemeStyle = this.config?.dark_mode
            ? "color-scheme: dark; --ha-dialog-surface-background: #111318; --card-background-color: #111318; --ha-card-background: #111318; --mdc-theme-surface: #111318; --primary-background-color: #111318; --secondary-background-color: #292d35; --primary-text-color: #f4f5f7; --text-primary-color: #f4f5f7; --secondary-text-color: #b6bbc5; --divider-color: rgba(255, 255, 255, 0.12);"
            : "";
        let remoteName = this.config?.extensions[sipCore.remoteExtension || ""]?.name || sipCore.remoteName;

        switch (sipCore.callState) {
            case CALLSTATE.IDLE:
                statusText = "No active call";
                phoneIcon = "mdi:phone";
                break;
            case CALLSTATE.INCOMING:
                statusText = "Incoming call from " + remoteName;
                phoneIcon = "mdi:phone-incoming";
                break;
            case CALLSTATE.OUTGOING:
                statusText = "Outgoing call to " + remoteName;
                phoneIcon = "mdi:phone-outgoing";
                break;
            case CALLSTATE.CONNECTED:
                statusText = "Connected to " + remoteName;
                phoneIcon = "mdi:phone-in-talk";
                break;
            case CALLSTATE.CONNECTING:
                statusText = "Connecting to " + remoteName;
                phoneIcon = "mdi:phone";
                break;
            default:
                statusText = "Unknown call state";
                phoneIcon = "mdi:phone";
                break;
        }

        if (
            sipCore.callState !== CALLSTATE.IDLE &&
            sipCore.remoteExtension !== null &&
            sipCore.remoteVideoStream === null
        ) {
            camera = this.config.extensions[sipCore.remoteExtension]?.camera_entity || "";
            if (!camera) {
                if (sipCore.remoteAudioStream !== null) {
                    if (this.audioVisualizer === undefined) {
                        this.audioVisualizer = new AudioVisualizer(this.renderRoot, sipCore.remoteAudioStream, 16);
                    }
                } else {
                    this.audioVisualizer = undefined;
                }
            }
        }

        return html`
            <ha-dialog ?open=${this.configuratorOpen} @closed=${() => {
            this.configuratorOpen = false;
            if (!this.open) this.closePopup();
        }} hideActions flexContent .heading=${true} data-domain="camera" ?large=${this.config.large}>
                <ha-dialog-header slot="heading">
                    <ha-icon-button-prev
                        slot="navigationIcon"
                        @click=${() => {
                            this.configuratorOpen = false;
                            this.openPopup();
                        }}>
                    </ha-icon-button-prev>
                    <span slot="title" .title="Call">SIP Call Settings</span>
                </ha-dialog-header>
                <div tabindex="-1" dialogInitialFocus class="form">
                    <ha-select
                        naturalMenuWidth
                        fixedMenuPosition
                        icon
                        label=${"Audio Output"}
                        .value="${sipCore.AudioOutputId || "null"}"
                        @selected=${this.handleAudioOutputChange}
                        @closed="${(event: { stopPropagation: () => any }) => event.stopPropagation()}">
                        <ha-list-item
                            graphic="icon"
                            .value="${"null"}"
                            ?selected=${sipCore.AudioOutputId === null}>
                            Default Output
                            <ha-icon slot="graphic" .icon=${"mdi:headphones"}></ha-icon>
                        </ha-list-item>
                        ${this.outputDevices.map(
                            (device) => html`
                                <ha-list-item
                                    graphic="icon"
                                    .value="${device.deviceId}"
                                    ?selected=${sipCore.AudioOutputId === device.deviceId}
                                >
                                    ${device.label}
                                    <ha-icon slot="graphic" .icon=${"mdi:headphones"}></ha-icon>
                                </ha-list-item>
                            `,
                        )}
                        <ha-icon slot="icon" .icon=${"mdi:headphones"}></ha-icon>
                    </ha-select>
                    <ha-select
                        naturalMenuWidth
                        fixedMenuPosition
                        icon
                        label=${"Audio Input"}
                        .value="${sipCore.AudioInputId || "null"}"
                        @selected=${this.handleAudioInputChange}
                        @closed="${(event: { stopPropagation: () => any }) => event.stopPropagation()}">
                        <ha-list-item
                            graphic="icon"
                            .value="${"null"}"
                            ?selected=${sipCore.AudioInputId === null}>
                            Default Input
                            <ha-icon slot="graphic" .icon=${"mdi:microphone"}></ha-icon>
                        </ha-list-item>
                        ${this.inputDevices.map(
                            (device) => html`
                                <ha-list-item
                                    graphic="icon"
                                    .value="${device.deviceId}"
                                    ?selected=${sipCore.AudioInputId === device.deviceId}
                                >
                                    ${device.label}
                                    <ha-icon slot="graphic" .icon=${"mdi:microphone"}></ha-icon>
                                </ha-list-item>
                            `,
                        )}
                        <ha-icon slot="icon" .icon=${"mdi:microphone"}></ha-icon>
                    </ha-select>
                    <ha-settings-row>
                        <span slot="heading">Logged in as ${sipCore.user.ha_username} <span style="color: gray;">(${
            sipCore.user.extension
        })</span></span>
                        <span slot="description">The current user used to log in to the SIP server. You can configure users in the SIP Core options</span> 
                    </ha-settings-row>
                    <ha-settings-row>
                        <span slot="heading">Is ${
                            sipCore.registered ? "registered" : "not registered"
                        } <span style="color: gray;">(${sipCore.registered ? "true" : "false"})</span></span>
                        <span slot="description">The current registration status of the SIP client. If not registered, check browser console and Asterisk logs for more information</span>
                    </ha-settings-row>
                    <ha-settings-row>
                        <span slot="heading">Call state is ${sipCore.callState}</span>
                        <span slot="description">The current call state of the SIP client</span>
                    </ha-settings-row>
                    <ha-settings-row>
                        <span slot="heading">SIP-Core <span style="color: gray;">v${sipCore.version}</span></span>
                        <span slot="description">The main SIP call system, created by Jordy Kuhne</span> 
                    </ha-settings-row>
                </div>
            </ha-dialog>

            <ha-dialog ?open=${this.open} ?dark=${this.config.dark_mode === true} style=${dialogThemeStyle} @closed=${
            this.closePopup
        } .preventScrimClose=${true} hideActions flexContent .heading=${true} data-domain="camera" .width=${
            (this.expanded ?? Boolean(this.config.large)) ? "large" : "medium"
        }>
                <ha-dialog-header slot="heading">
                    <ha-icon-button
                        dialogAction="cancel"
                        slot="navigationIcon"
                        label="Close">
                        <ha-icon .icon=${"mdi:close"}></ha-icon>
                    </ha-icon-button>
                    <div slot="title" class="row">
                        <span>${statusText}</span>
                        <span style="color: gray;">${sipCore.callDuration}</span>
                    </div>
                    <ha-icon-button
                        dialogAction="settings"
                        slot="actionItems"
                        label="Settings"
                        @click="${async () => {
                            this.outputDevices = await sipCore.getAudioDevices(AUDIO_DEVICE_KIND.OUTPUT);
                            this.inputDevices = await sipCore.getAudioDevices(AUDIO_DEVICE_KIND.INPUT);
                            this.configuratorOpen = true;
                            this.requestUpdate();
                        }}">
                        <ha-icon .icon=${"mdi:cog-outline"}></ha-icon>
                    </ha-icon-button>
                    <ha-icon-button
                        slot="actionItems"
                        label=${(this.expanded ?? Boolean(this.config.large)) ? "Restore popup size" : "Enlarge popup"}
                        @click=${() => {
                            this.expanded = !(this.expanded ?? Boolean(this.config.large));
                            this.requestUpdate();
                        }}>
                        <ha-icon .icon=${(this.expanded ?? Boolean(this.config.large)) ? "mdi:fullscreen-exit" : "mdi:fullscreen"}></ha-icon>
                    </ha-icon-button>
                    <ha-button-menu
                        corner="BOTTOM_END"
                        menucorner="END"
                        slot="actionItems"
                        fixed
                        @closed="${(event: { stopPropagation: () => any }) => event.stopPropagation()}"
                    >
                        <ha-icon-button
                            slot="trigger"
                            label="More">
                            <ha-icon .icon=${"mdi:dots-vertical"}></ha-icon>
                        </ha-icon-button>
                        <ha-list-item
                            graphic="icon"
                            hasmeta
                            @click="${() => {
                                window.open("https://tech7fox.github.io/sip-hass-docs", "_blank");
                            }}">
                            Documentation
                            <ha-icon slot="graphic" .icon=${"mdi:bookshelf"}></ha-icon>
                            <ha-icon slot="meta" .icon=${"mdi:open-in-new"}></ha-icon>
                        </ha-list-item>
                        <ha-list-item
                            graphic="icon"
                            hasmeta
                            @click="${() => {
                                window.open("https://github.com/TECH7Fox/sipcore-hass-integration", "_blank");
                            }}">
                            Github
                            <ha-icon slot="graphic" .icon=${"mdi:github"}></ha-icon>
                            <ha-icon slot="meta" .icon=${"mdi:open-in-new"}></ha-icon>
                        </ha-list-item>
                    </ha-button-menu>
                </ha-dialog-header>
                <div tabindex="-1" dialogInitialFocus>
                    <div class="content">
                        <div id="audioVisualizer" style="display: ${
                            sipCore.callState !== CALLSTATE.IDLE && !camera && sipCore.remoteVideoStream === null
                                ? "block"
                                : "none"
                        }"></div>
                        <video poster="noposter" style="display: ${
                            sipCore.remoteVideoStream === null ? "none" : "block"
                        }" playsinline id="remoteVideo"></video>
                        ${
                            sipCore.callState === CALLSTATE.IDLE
                                ? html`
                                      <div>
                                          <span>No active call</span>
                                      </div>
                                  `
                                : camera
                                ? this.renderCameraStream(camera)
                                : ""
                        }
                    </div>
                    <div class="bottom-row">
                        <div class="control-group call-group">
                            <button
                                type="button"
                                class="control-button answer-button"
                                aria-label="Answer call"
                                @click="${() => sipCore.answerCall()}">
                                <ha-icon .icon=${phoneIcon}></ha-icon>
                            </button>
                        </div>
                        <div class="control-group action-group">
                            ${this.config.buttons.map((button) => {
                                if (button.type === ButtonType.SERVICE_CALL) {
                                    return html`
                                        <button
                                            type="button"
                                            class="control-button action-button ${button.icon?.toLowerCase().includes('key') ? 'key-button' : ''}"
                                            aria-label="${button.label}"
                                            @click="${() => {
                                                const { domain, service, ...service_data } = button.data;
                                                this.hass.callService(domain, service, service_data);
                                            }}"
                                        >
                                            <ha-icon .icon=${button.icon}></ha-icon>
                                        </button>
                                    `;
                                } else if (button.type === ButtonType.DTMF) {
                                    return html`
                                        <button
                                            type="button"
                                            class="control-button action-button ${button.icon?.toLowerCase().includes('key') ? 'key-button' : ''}"
                                            aria-label="${button.label}"
                                            @click="${() => {
                                                sipCore.RTCSession?.sendDTMF(button.data);
                                            }}"
                                        >
                                            <ha-icon .icon=${button.icon}></ha-icon>
                                        </button>
                                    `;
                                }
                            })}
                        </div>
                        <div class="control-group audio-group">
                            <button
                                type="button"
                                class="control-button action-button"
                                aria-label="Mute or unmute microphone"
                                ?disabled="${sipCore.RTCSession === null}"
                                @click="${() => {
                                    if (sipCore.RTCSession?.isMuted().audio)
                                        sipCore.RTCSession?.unmute({ audio: true });
                                    else sipCore.RTCSession?.mute({ audio: true });
                                    this.requestUpdate();
                                }}">
                                <ha-icon
                                    .icon="${
                                        sipCore.RTCSession !== null && sipCore.RTCSession?.isMuted().audio
                                            ? "mdi:microphone-off"
                                            : "mdi:microphone"
                                    }"></ha-icon>
                            </button>
                            <button
                                type="button"
                                class="control-button action-button"
                                aria-label="Mute or unmute camera"
                                style="display: ${sipCore.config.sip_video ? "flex" : "none"}"
                                ?disabled="${sipCore.RTCSession === null}"
                                @click="${() => {
                                    if (sipCore.RTCSession?.isMuted().video)
                                        sipCore.RTCSession?.unmute({ video: true });
                                    else sipCore.RTCSession?.mute({ video: true });
                                    this.requestUpdate();
                                }}">
                                <ha-icon
                                    .icon="${
                                        sipCore.RTCSession !== null && sipCore.RTCSession?.isMuted().video
                                            ? "mdi:video-off"
                                            : "mdi:video"
                                    }"></ha-icon>
                            </button>
                        </div>
                        <div class="control-group call-group">
                            <button
                                type="button"
                                class="control-button end-call-button"
                                aria-label="End call"
                                @click="${() => this.endCallAndClose()}">
                                <ha-icon .icon=${"mdi:phone-hangup"}></ha-icon>
                            </button>
                        </div>
                    </div>
                </div>
            </ha-dialog>
        `;
    }

    async firstUpdated() {

    }

    private handleAudioInputChange(event: Event) {
        const select = event.target as HTMLSelectElement;
        sipCore.AudioInputId = select.value === "null" ? null : select.value;
        this.requestUpdate();
    }

    private handleAudioOutputChange(event: Event) {
        const select = event.target as HTMLSelectElement;
        sipCore.AudioOutputId = select.value === "null" ? null : select.value;
        this.requestUpdate();
    }

    setupButton() {
        // Check if the header button should be hidden
        if (this.config.hide_header_button === true) {
            console.debug("Header button is disabled by configuration");
            return;
        }

        const homeAssistant = document.getElementsByTagName("home-assistant")[0];
        const panel = homeAssistant?.shadowRoot
            ?.querySelector("home-assistant-main")
            ?.shadowRoot?.querySelector("ha-panel-lovelace");

        if (panel === null) {
            console.debug("panel not found!");
            return;
        }

        const actionItems = panel?.shadowRoot?.querySelector("hui-root")?.shadowRoot?.querySelector(".action-items");

        if (actionItems?.querySelector("#sipcore-call-button")) {
            return;
        }

        const callButton = document.createElement("ha-icon-button") as any;
        callButton.label = "Open Call Popup";
        const icon = document.createElement("ha-icon") as any;
        icon.style = "display: flex; align-items: center; justify-content: center;";
        (icon as any).icon = "mdi:phone";
        callButton.slot = "actionItems";
        callButton.id = "sipcore-call-button";
        callButton.appendChild(icon);
        callButton.addEventListener("click", () => {
            this.open = true;
            this.requestUpdate();
        });
        actionItems?.appendChild(callButton);

        if (!this.buttonListenerActive) {
            this.buttonListenerActive = true;
            window.addEventListener("location-changed", () => {
                console.debug("View changed, setting up button again...");
                this.setupButton();
            });
        }
        this.updateButtonState();
    }

    private updateButtonState() {
        const homeAssistant = document.getElementsByTagName("home-assistant")[0];
        const panel = homeAssistant?.shadowRoot
            ?.querySelector("home-assistant-main")
            ?.shadowRoot?.querySelector("ha-panel-lovelace");

        const actionItems = panel?.shadowRoot?.querySelector("hui-root")?.shadowRoot?.querySelector(".action-items");
        const callButton = actionItems?.querySelector("#sipcore-call-button") as HTMLElement;

        if (callButton) {
            if (sipCore.registered) {
                callButton.style.color = "";
            } else {
                callButton.style.color = "var(--label-badge-red)";
            }
        }
    }
}
