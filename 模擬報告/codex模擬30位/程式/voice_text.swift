// 本機音檔 ASR。requiresOnDeviceRecognition=true；沒有離線模型時直接失敗，不退回網路。
import Foundation
import Speech
func fail(_ message: String) -> Never {
    FileHandle.standardError.write((message + "\n").data(using: .utf8)!)
    exit(1)
}
if CommandLine.arguments.count < 2 { fail("用法：voice-text 音檔.wav [zh_TW]") }
let file = URL(fileURLWithPath: CommandLine.arguments[1])
var permissionDone = false
var auth = SFSpeechRecognizer.authorizationStatus()
if auth == .notDetermined {
    SFSpeechRecognizer.requestAuthorization { status in auth = status; permissionDone = true }
    let limit = Date().addingTimeInterval(60)
    while !permissionDone && Date() < limit { RunLoop.current.run(until: Date().addingTimeInterval(0.05)) }
}
if auth != .authorized { fail("未取得本機語音辨識權限；請在系統設定開啟，或使用既有的本機ASR工具。") }
let locale = CommandLine.arguments.count > 2 ? CommandLine.arguments[2] : "zh_TW"
guard let recognizer = SFSpeechRecognizer(locale: Locale(identifier: locale)), recognizer.supportsOnDeviceRecognition else {
    fail("這個語系的離線語音辨識不可用；不會改用網路辨識。")
}
let request = SFSpeechURLRecognitionRequest(url: file)
request.requiresOnDeviceRecognition = true
request.shouldReportPartialResults = false
var done = false
var text = ""
var issue: Error?
let task = recognizer.recognitionTask(with: request) { result, error in
    if let result = result, result.isFinal { text = result.bestTranscription.formattedString; done = true }
    if let error = error { issue = error; done = true }
}
let deadline = Date().addingTimeInterval(110)
while !done && Date() < deadline { RunLoop.current.run(until: Date().addingTimeInterval(0.05)) }
if !done { task.cancel(); fail("本機ASR逾時") }
if text.isEmpty { fail("本機ASR未辨識到字：\(String(describing: issue))") }
print(text.applyingTransform(StringTransform("Hans-Hant"), reverse: false) ?? text)
