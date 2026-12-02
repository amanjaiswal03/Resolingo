import Foundation

/// Everything the learner said during one turn, across recognizer restarts.
///
/// Apple's live recognizer drops what it heard earlier in two ways. After a
/// pause, a partial result can start over with only the newest words. And a
/// task can end on its own (silence, or its time limit) while the learner is
/// still answering, so a new task has to pick up the rest. Earlier words are
/// kept here so a long or slow answer is graded as a whole.
struct SpokenSegments {
  private(set) var committed: [String] = []
  private(set) var committedConfidences: [Float] = []
  /// The newest text from the task that is running now.
  private(set) var current = ""
  private(set) var currentConfidences: [Float] = []

  var text: String {
    (committed + [current]).filter { !$0.isEmpty }.joined(separator: " ")
  }

  var confidences: [Float] {
    committedConfidences + currentConfidences
  }

  /// A result from the running task. Returns true when it started over and the
  /// earlier text was kept.
  @discardableResult
  mutating func update(_ text: String, confidences: [Float]) -> Bool {
    let next = text.trimmingCharacters(in: .whitespacesAndNewlines)
    var restarted = false
    if Self.startedOver(previous: current, next: next) {
      commitCurrent()
      restarted = true
    }
    current = next
    currentConfidences = confidences
    return restarted
  }

  /// The running task ended. Keep its text; a new task adds to it.
  mutating func commitCurrent() {
    guard !current.isEmpty else { return }
    committed.append(current)
    committedConfidences.append(contentsOf: currentConfidences)
    current = ""
    currentConfidences = []
  }

  /// A revision keeps the opening word or grows the text. A restart is shorter
  /// and opens with something else.
  static func startedOver(previous: String, next: String) -> Bool {
    let before = words(previous)
    let after = words(next)
    guard let first = before.first, let opening = after.first, opening != first else { return false }
    if before.count >= 2 { return after.count < before.count }
    // Japanese and Chinese have no spaces. Compare characters instead.
    let earlier = Array(first)
    let later = Array(after.joined())
    guard earlier.count >= 4, let start = earlier.first, let restart = later.first else { return false }
    return restart != start && later.count * 2 <= earlier.count
  }

  private static func words(_ text: String) -> [String] {
    text.lowercased()
      .components(separatedBy: .whitespacesAndNewlines)
      .map { $0.trimmingCharacters(in: .punctuationCharacters.union(.symbols)) }
      .filter { !$0.isEmpty }
  }
}
