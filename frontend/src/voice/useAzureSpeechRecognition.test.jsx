import { act, renderHook } from "@testing-library/react";
import useAzureSpeechRecognition from "./useAzureSpeechRecognition";
import { recognizeSpeechAudio } from "./azureSpeechClient";

jest.mock("./azureSpeechClient", () => ({
  recognizeSpeechAudio: jest.fn(),
  speechClientErrorToMessageKey: jest.fn(() => "voice.recognitionFailed"),
}));

test("abort stops microphone capture, resets listening state, and does not upload audio", async () => {
  const track = { stop: jest.fn() };
  const processor = { connect: jest.fn(), disconnect: jest.fn() };
  const source = { connect: jest.fn(), disconnect: jest.fn() };
  const context = {
    state: "running",
    sampleRate: 48000,
    destination: {},
    close: jest.fn(() => Promise.resolve()),
    createMediaStreamSource: jest.fn(() => source),
    createScriptProcessor: jest.fn(() => processor),
    createGain: jest.fn(() => ({ gain: { value: 1 }, connect: jest.fn() })),
  };
  const originalAudioContext = window.AudioContext;
  const originalMediaDevices = navigator.mediaDevices;
  Object.defineProperty(window, "AudioContext", { configurable: true, value: jest.fn(() => context) });
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: { getUserMedia: jest.fn(async () => ({ getTracks: () => [track] })) },
  });

  try {
    const { result } = renderHook(() => useAzureSpeechRecognition({ enabled: true }));
    await act(async () => {
      await result.current.start();
    });
    expect(result.current.status).toBe("listening");

    act(() => result.current.abort());

    expect(result.current.status).toBe("idle");
    expect(track.stop).toHaveBeenCalledTimes(1);
    expect(recognizeSpeechAudio).not.toHaveBeenCalled();
  } finally {
    Object.defineProperty(window, "AudioContext", { configurable: true, value: originalAudioContext });
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: originalMediaDevices });
  }
});

test("does not start capture if microphone permission resolves after abort", async () => {
  const track = { stop: jest.fn() };
  const processor = { connect: jest.fn(), disconnect: jest.fn() };
  const source = { connect: jest.fn(), disconnect: jest.fn() };
  const context = {
    state: "running",
    sampleRate: 48000,
    destination: {},
    close: jest.fn(() => Promise.resolve()),
    createMediaStreamSource: jest.fn(() => source),
    createScriptProcessor: jest.fn(() => processor),
    createGain: jest.fn(() => ({ gain: { value: 1 }, connect: jest.fn() })),
  };
  const originalAudioContext = window.AudioContext;
  const originalMediaDevices = navigator.mediaDevices;
  let resolveStream;
  Object.defineProperty(window, "AudioContext", { configurable: true, value: jest.fn(() => context) });
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: { getUserMedia: jest.fn(() => new Promise((resolve) => { resolveStream = resolve; })) },
  });

  try {
    const { result } = renderHook(() => useAzureSpeechRecognition({ enabled: true }));
    let startRequest;
    await act(async () => {
      startRequest = result.current.start();
      await Promise.resolve();
    });

    act(() => result.current.abort());
    await act(async () => {
      resolveStream({ getTracks: () => [track] });
      await startRequest;
    });

    expect(result.current.status).toBe("idle");
    expect(track.stop).toHaveBeenCalledTimes(1);
    expect(context.createMediaStreamSource).not.toHaveBeenCalled();
  } finally {
    Object.defineProperty(window, "AudioContext", { configurable: true, value: originalAudioContext });
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: originalMediaDevices });
  }
});
