const fs = require('fs')
const path = require('path')
const temp = require('temp').track()
const {Writable} = require('stream')
const {assert} = require('chai')
const {TextBuffer, MarkerIndex} = require('../..')
const Random = require('random-seed')
const TestDocument = require('./helpers/test-document')
const {traverse} = require('./helpers/point-helpers')
const {getExtent} = require('./helpers/text-helpers')
const words = require('./helpers/words')
const MAX_INT32 = 4294967296

const isWindows = process.platform === 'win32'

async function wait (ms) {
  return new Promise(r => setTimeout(r, ms));
}

const encodings = [
  'big5hkscs',
  'cp850',
  'cp866',
  'cp932',
  'cp950',
  'eucjp',
  'euckr',
  'gb18030',
  'gbk',
  'ISO-8859-4',
  'iso88591',
  'iso885913',
  'iso885915',
  'iso88592',
  'iso88593',
  'iso88594',
  'iso88595',
  'iso88596',
  'iso88597',
  'iso88598',
  'iso88599',
  'koi8r',
  'koi8u',
  'shift_jis',
  'shiftjis',
  'UTF-16-LE',
  'UTF-8',
  'utf16be',
  'UTF16BE',
  'utf16le',
  'UTF16LE',
  'utf8',
  'UTF8',
  'WINDOWS_1252',
  'windows1250',
  'windows1251',
  'windows1252',
  'windows1253',
  'windows1254',
  'windows1255',
  'windows1256',
  'windows1257',
  'windows1258'
]

if (process.platform === 'darwin') {
  encodings.push(
    'macroman',
    'MAC-ROMAN'
  )
}

if (process.platform !== 'win32') {
  encodings.push(
    'iso885910',
    'iso885914',
    'iso885916'
  )
}

if (process.platform === 'win32') {
  encodings.push(
    'cp437'
  )
}

describe('TextBuffer', () => {
  describe('.load', () => {
    if (!TextBuffer.prototype.load) return;

    it('can load from a file at a given path', () => {
      const buffer = new TextBuffer()

      const {path: filePath} = temp.openSync()
      const content = 'a\nb\nc\n'.repeat(10 * 1024)
      fs.writeFileSync(filePath, content)

      const percentages = []
      return buffer.load(filePath, (percentDone) => {
        return percentages.push(percentDone);
      })
        .then(() => {
          assert.equal(buffer.getText(), content)
          assert.deepEqual(percentages, percentages.map(Number).sort((a, b) => a - b))
          assert(percentages[0] >= 0)
          assert(percentages[percentages.length - 1] == 100)
        })
    })

    it('can load from a given stream', () => {
      const buffer = new TextBuffer()

      const {path: filePath} = temp.openSync()
      const fileContent = 'abc def ghi jkl\n'.repeat(10 * 1024)
      fs.writeFileSync(filePath, fileContent)

      const percentages = []
      const stream = fs.createReadStream(filePath)
      return buffer.load(stream, (percentage) => percentages.push(percentage))
        .then(() => {
          assert.equal(buffer.getText(), fileContent)
          assert.deepEqual(percentages, percentages.map(Number).sort((a, b) => a - b))
          assert(percentages[percentages.length - 1] == 100)
        })
    })

    it('can load from a given stream with an encoding already set', () => {
      const buffer = new TextBuffer()

      const {path: filePath} = temp.openSync()
      const fileContent = 'abc def ghi jkl\n'.repeat(1024)
      fs.writeFileSync(filePath, fileContent)

      const stream = fs.createReadStream(filePath, 'utf8')
      return buffer.load(stream).then(() => {
        assert.equal(buffer.getText(), fileContent)
      })
    })

    it('resolves with a Patch representing the difference between the old and new text', () => {
      const buffer = new TextBuffer('cat\ndog\nelephant\nfox')
      const {path: filePath} = temp.openSync()
      fs.writeFileSync(filePath, 'bug\ncat\ndog\nelephant\nfox\ngoat')

      let progressCallbackPatch
      return buffer.load(filePath, (percentDone, patch) => {
        progressCallbackPatch = patch
      }).then(patch => {

        // The patch is also passed to the progress callback on the final call.
        assert.equal(progressCallbackPatch, patch)

        assert.deepEqual(toPlainObject(patch.getChanges()), [
          {
            oldStart: {row: 0, column: 0}, oldEnd: {row: 0, column: 0},
            newStart: {row: 0, column: 0}, newEnd: {row: 1, column: 0},
            oldText: '',
            newText: 'bug\n'
          },
          {
            oldStart: {row: 3, column: 3}, oldEnd: {row: 3, column: 3},
            newStart: {row: 4, column: 3}, newEnd: {row: 5, column: 4},
            oldText: '',
            newText: '\ngoat'
          }
        ])
      })
    })

    it('resolves with an empty patch when the contents of the file have not changed', () => {
      const buffer = new TextBuffer('cat\ndog\nelephant\nfox')
      const {path: filePath} = temp.openSync()
      fs.writeFileSync(filePath, 'cat\ndog\nelephant\nfox')

      return buffer.load(filePath).then(patch => {
        assert.deepEqual(patch.getChanges(), [])
        assert.equal(buffer.getText(), 'cat\ndog\nelephant\nfox')
      })
    })

    it('can load a file in a non-UTF8 encoding', () => {
      const buffer = new TextBuffer()

      const {path: filePath} = temp.openSync()
      const content = 'a\nb\nc\n'.repeat(10)
      fs.writeFileSync(filePath, content, 'utf16le')

      return buffer.load(filePath, {encoding: 'UTF-16LE'}).then(() =>
        assert.equal(buffer.getText(), content)
      )
    })

    it('rejects its promise if an invalid encoding is given', () => {
      const buffer = new TextBuffer()

      const {path: filePath} = temp.openSync()
      const content = 'a\nb\nc\n'.repeat(10)
      fs.writeFileSync(filePath, content, 'utf16le')

      let rejection = null
      return buffer.load(filePath, {encoding: 'GARBAGE16'})
        .catch(error => rejection = error)
        .then(() => assert.equal(rejection.message, 'Invalid encoding name: GARBAGE16'))
    })

    it('aborts if the buffer is modified before the load', () => {
      const buffer = new TextBuffer('abc')
      const {path: filePath} = temp.openSync()
      fs.writeFileSync(filePath, 'def')

      buffer.setText('ghi')

      return buffer.load(filePath).then(result => {
        assert.equal(result, null)
        assert.equal(buffer.getText(), 'ghi')
        assert.ok(buffer.isModified())
      })
    })

    it('aborts if the buffer is modified during the load', () => {
      const buffer = new TextBuffer('abc')
      const {path: filePath} = temp.openSync()
      fs.writeFileSync(filePath, 'def')

      const loadPromise = buffer.load(filePath).then(result => {
        assert.equal(result, null)
        assert.equal(buffer.getText(), 'ghi')
        assert.ok(buffer.isModified())
      })

      buffer.setText('ghi')
      return loadPromise
    })

    it('aborts if the progress callback returns false during the load', () => {
      const buffer = new TextBuffer('abc')
      const filePath = temp.openSync().path
      fs.writeFileSync(filePath, '123456789\n'.repeat(100))

      let progressCount = 0
      function progressCallback() {
        progressCount++
        return false
      }

      return buffer.load(filePath, progressCallback).then((patch) => {
        assert.notOk(patch)
        assert.equal(progressCount, 1)
        assert.equal(buffer.getText(), 'abc')
        assert.notOk(buffer.isModified())
      })
    })

    it('aborts if the final progress callback returns false', () => {
      const buffer = new TextBuffer('abc')
      const filePath = temp.openSync().path

      function progressCallback(percentDone, patch) {
        if (patch) return false
      }

      return buffer.load(filePath, progressCallback).then((patch) => {
        assert.notOk(patch)
        assert.equal(buffer.getText(), 'abc')
        assert.notOk(buffer.isModified())
      })
    })

    it('can handle a variety of encodings', () => {
      const filePath = temp.openSync().path
      fs.writeFileSync(filePath, 'abc', 'ascii')

      return Promise.all(encodings.map((encoding) =>
        new TextBuffer().load(filePath, {encoding})
      ))
    })

    it('handles paths containing non-ascii characters', () => {
      const directory = temp.mkdirSync()
      const filePath = path.join(directory, 'русский.txt')
      fs.writeFileSync(filePath, 'Hello')
      const buffer = new TextBuffer()
      return buffer.load(filePath).then(() => {
        assert.equal(buffer.getText(), 'Hello')

        buffer.setTextInRange(Range(Point(0, 5), Point(0, 5)), '!')
        return buffer.save(filePath).then(() => {
          assert.equal(fs.readFileSync(filePath), 'Hello!')
        })
      })
    })

    describe('when the `force` option is set to true', () => {
      it('discards any modifications and incorporates that change into the resolved patch', () => {
        const buffer = new TextBuffer('abcdef')
        const {path: filePath} = temp.openSync()
        fs.writeFileSync(filePath, '  abcdef')

        buffer.setTextInRange(Range(Point(0, 3), Point(0, 3)), ' ')
        assert.equal(buffer.getText(), 'abc def')
        assert.ok(buffer.isModified())

        const loadPromise = buffer.load(filePath, {force: true}).then(patch => {
          assert.equal(buffer.getText(), '  abcdef')
          assert.notOk(buffer.isModified())
          assert.deepEqual(toPlainObject(patch.getChanges()), [
            {
              oldStart: {row: 0, column: 0}, oldEnd: {row: 0, column: 0},
              newStart: {row: 0, column: 0}, newEnd: {row: 0, column: 2},
              oldText: '',
              newText: '  '
            },
            {
              oldStart: {row: 0, column: 3}, oldEnd: {row: 0, column: 4},
              newStart: {row: 0, column: 5}, newEnd: {row: 0, column: 5},
              oldText: ' ',
              newText: ''
            },
            {
              oldStart: {row: 0, column: 7}, oldEnd: {row: 0, column: 8},
              newStart: {row: 0, column: 8}, newEnd: {row: 0, column: 8},
              oldText: ' ',
              newText: ''
            }
          ])
        })

        buffer.setTextInRange(Range(Point(0, 7), Point(0, 7)), ' ')
        assert.equal(buffer.getText(), 'abc def ')
        assert.ok(buffer.isModified())

        return loadPromise
      })

      it('marks the buffer as unmodified even if the reload does not change the text', () => {
        const buffer = new TextBuffer('abcdef')

        const {path: filePath} = temp.openSync()
        const fileContent = '  abcdef'
        fs.writeFileSync(filePath, fileContent)

        buffer.setTextInRange(Range(Point(0, 0), Point(0, 0)), '  ')
        assert.ok(buffer.isModified())
        assert.equal(buffer.getText(), fileContent)

        return buffer.load(filePath, {force: true}).then(patch => {
          assert.equal(patch.getChanges(), 0)
          assert.equal(buffer.getText(), '  abcdef')
          assert.notOk(buffer.isModified())
        })
      })
    })

    describe('when the `patch` option is set to false', () => {
      it('does not compute a Patch representing the changes', () => {
        const buffer = new TextBuffer()

        const filePath = temp.openSync().path
        fs.writeFileSync(filePath, 'abc')

        return buffer.load(filePath, {patch: false}).then((patch) => {
          assert.equal(patch, null)
          assert.equal(buffer.getText(), 'abc')

          buffer.setTextInRange(Range(Point(0, 0), Point(0, 0)), '  ')
          return buffer.load(filePath, {patch: false, force: true}).then((patch) => {
            assert.equal(patch, null)
            assert.equal(buffer.getText(), 'abc')
          })
        })
      })
    })

    describe('error handling', () => {
      it('rejects with an error if the path points to a directory', (done) => {
        const buffer = new TextBuffer()
        const filePath = temp.mkdirSync()

        return buffer.load(filePath)
          .then(() => {
            done(new Error('Expected an error'))
          })
          .catch((error) => {
            if (!isWindows) {
              assert.include(error.message, ' read ')
              assert.equal(error.code, 'EISDIR')
            }
            assert.equal(error.path, filePath)
            done()
          })
      })

      it('rejects with an error if the path is a circular symlink', (done) => {
        const tempDir = temp.mkdirSync()
        const filePath = path.join(tempDir, 'one')
        const otherPath = path.join(tempDir, 'two')
        fs.symlinkSync(filePath, otherPath)
        fs.symlinkSync(otherPath, filePath)

        const buffer = new TextBuffer()
        return buffer.load(filePath)
          .then(() => {
            done(new Error('Expected an error'))
          })
          .catch((error) => {
            if (!isWindows) {
              assert.include(error.message, ' open ')
              assert.equal(error.code, 'ELOOP')
            }
            assert.equal(error.path, filePath)
            done()
          })
      })
    })
  })

  describe('.baseTextMatchesFile', () => {
    if (!TextBuffer.prototype.baseTextMatchesFile) return;

    it('indicates whether the base text matches the contents of the given file path', () => {
      const content = 'abc'

      const buffer = new TextBuffer(content)

      const {path: filePath} = temp.openSync()
      fs.writeFileSync(filePath, content)

      return buffer.baseTextMatchesFile(filePath).then((result) => {
        assert.ok(result)
      }).then(() => {
        fs.writeFileSync(filePath, content + '!')
        return buffer.baseTextMatchesFile(filePath)
      }).then((result) => {
        assert.notOk(result)
      })
    })

    it('indicates whether the base text matches the contents of the given stream', () => {
      const content = 'abc'

      const buffer = new TextBuffer(content)

      const {path: filePath} = temp.openSync()
      fs.writeFileSync(filePath, content)

      return buffer.baseTextMatchesFile(fs.createReadStream(filePath)).then((result) => {
        assert.ok(result)
      }).then(() => {
        fs.writeFileSync(filePath, content + '!')
        return buffer.baseTextMatchesFile(fs.createReadStream(filePath))
      }).then((result) => {
        assert.notOk(result)
      })
    })

    const lengthCases = [
      {description: 'an empty file against a non-empty base text', baseText: 'abc', fileContent: '', expected: false},
      {description: 'a file that is a prefix of the base text', baseText: 'abcdef', fileContent: 'abc', expected: false},
      {description: 'a file that extends the base text', baseText: 'abc', fileContent: 'abcdef', expected: false},
      {description: 'an empty file against an empty base text', baseText: '', fileContent: '', expected: true},
      {description: 'a file identical to the base text', baseText: 'abcdef', fileContent: 'abcdef', expected: true}
    ]

    const sources = {
      'file path': (filePath) => filePath,
      'stream': (filePath) => fs.createReadStream(filePath)
    }

    for (const [sourceName, toSource] of Object.entries(sources)) {
      for (const {description, baseText, fileContent, expected} of lengthCases) {
        it(`reports ${expected ? 'a match' : 'no match'} for ${description} (${sourceName})`, async () => {
          const buffer = new TextBuffer(baseText)
          const {path: filePath} = temp.openSync()
          fs.writeFileSync(filePath, fileContent)

          assert.equal(await buffer.baseTextMatchesFile(toSource(filePath)), expected)
        })
      }
    }
  })

  describe('.loadSync', () => {
    if (!TextBuffer.prototype.loadSync) return;

    it('returns a Patch representing the difference between the old and new text', () => {
      const buffer = new TextBuffer('cat\ndog\nelephant\nfox')
      const {path: filePath} = temp.openSync()
      fs.writeFileSync(filePath, 'bug\ncat\ndog\nelephant\nfox\ngoat')

      const patch = buffer.loadSync(filePath, 'UTF-8')
      assert.deepEqual(toPlainObject(patch.getChanges()), [
        {
          oldStart: {row: 0, column: 0}, oldEnd: {row: 0, column: 0},
          newStart: {row: 0, column: 0}, newEnd: {row: 1, column: 0},
          oldText: '',
          newText: 'bug\n'
        },
        {
          oldStart: {row: 3, column: 3}, oldEnd: {row: 3, column: 3},
          newStart: {row: 4, column: 3}, newEnd: {row: 5, column: 4},
          oldText: '',
          newText: '\ngoat'
        }
      ])
    })
  })

  describe('.save', () => {
    if (!TextBuffer.prototype.save) return;

    it('writes the buffer\'s content to the given file', () => {
      const buffer = new TextBuffer('abcdefghijklmnopqrstuvwxyz')

      // Perform some edits just to exercise the saving logic
      buffer.setTextInRange(Range(Point(0, 3), Point(0, 3)), '123')
      buffer.setTextInRange(Range(Point(0, 7), Point(0, 7)), '456')
      assert.equal(buffer.getText(), 'abc123d456efghijklmnopqrstuvwxyz')

      const {path: filePath} = temp.openSync()
      const savePromise = buffer.save(filePath)

      buffer.setTextInRange(Range(Point(0, 11), Point(0, 11)), '789')
      assert.equal(buffer.getText(), 'abc123d456e789fghijklmnopqrstuvwxyz')

      return savePromise.then(() => {
        assert.equal(fs.readFileSync(filePath, 'utf8'), 'abc123d456efghijklmnopqrstuvwxyz')
        assert.equal(buffer.getText(), 'abc123d456e789fghijklmnopqrstuvwxyz')
      })
    })

    it('can write the buffer\'s content to a given stream', () => {
      const buffer = new TextBuffer('abcdefghijklmnopqrstuvwxyz')

      // Perform some edits just to exercise the saving logic
      buffer.setTextInRange(Range(Point(0, 3), Point(0, 3)), '123')
      buffer.setTextInRange(Range(Point(0, 7), Point(0, 7)), '456')
      assert.equal(buffer.getText(), 'abc123d456efghijklmnopqrstuvwxyz')

      const {path: filePath} = temp.openSync()
      const savePromise = buffer.save(fs.createWriteStream(filePath))

      buffer.setTextInRange(Range(Point(0, 11), Point(0, 11)), '789')
      assert.equal(buffer.getText(), 'abc123d456e789fghijklmnopqrstuvwxyz')

      return savePromise.then(() => {
        assert.equal(fs.readFileSync(filePath, 'utf8'), 'abc123d456efghijklmnopqrstuvwxyz')
        assert.equal(buffer.getText(), 'abc123d456e789fghijklmnopqrstuvwxyz')

        return buffer.save(fs.createWriteStream(filePath)).then(() => {
          assert.equal(fs.readFileSync(filePath, 'utf8'), 'abc123d456e789fghijklmnopqrstuvwxyz')
          assert.notOk(buffer.isModified())
        })
      })
    })

    it('can write the buffer\'s long content to a given stream', () => {
      const buffer = new TextBuffer('abc def ghi jkl\n'.repeat(10 * 1024))

      const {path: filePath} = temp.openSync()
      const stream = fs.createWriteStream(filePath)

      return buffer.save(stream).then(() => {
        assert.notOk(buffer.isModified())
        assert.equal(fs.readFileSync(filePath, 'utf8'), buffer.getText())
      })
    })

    it('handles concurrent saves', () => {
      const {path: filePath1} = temp.openSync()
      const {path: filePath2} = temp.openSync()
      const {path: filePath3} = temp.openSync()
      const {path: filePath4} = temp.openSync()

      const buffer = new TextBuffer('abc def ghi jkl\n'.repeat(10 * 1024))

      buffer.setTextInRange(Range(Point(10, 15), Point(10, 15)), ' mno')
      buffer.setTextInRange(Range(Point(20, 15), Point(20, 15)), ' mno')
      const text1 = buffer.getText()
      const savePromise1 = buffer.save(filePath1)

      buffer.setTextInRange(Range(Point(30, 15), Point(30, 15)), ' mno')
      buffer.setTextInRange(Range(Point(40, 15), Point(40, 15)), ' mno')
      const text2 = buffer.getText()
      const savePromise2 = buffer.save(filePath2)

      buffer.setTextInRange(Range(Point(50, 15), Point(50, 15)), ' mno')
      buffer.setTextInRange(Range(Point(60, 15), Point(60, 15)), ' mno')
      const text3 = buffer.getText()
      const savePromise3 = buffer.save(filePath3)

      buffer.setTextInRange(Range(Point(70, 15), Point(70, 15)), ' mno')
      buffer.setTextInRange(Range(Point(80, 15), Point(80, 15)), ' mno')
      const text4 = buffer.getText()
      const savePromise4 = buffer.save(filePath4)

      return Promise.all([savePromise1, savePromise2, savePromise3, savePromise4]).then(() => {
        assert.equal(fs.readFileSync(filePath1, 'utf8'), text1)
        assert.equal(fs.readFileSync(filePath2, 'utf8'), text2)
        assert.equal(fs.readFileSync(filePath3, 'utf8'), text3)
        assert.equal(fs.readFileSync(filePath4, 'utf8'), text4)

        assert.equal(buffer.getText(), text4)
        assert(!buffer.isModified())
      })
    })

    it('can handle a variety of encodings', () => {
      const {path: filePath} = temp.openSync()

      return Promise.all(encodings.map((encoding) =>
        new TextBuffer('abc').save(filePath, encoding)
      ))
    })

    it('can save to a stream when the buffer has been cleared (regression)', () => {
      const buffer = new TextBuffer('abc')
      buffer.setText('')

      const {path: filePath} = temp.openSync()
      const stream = fs.createWriteStream(filePath)

      return buffer.save(stream).then(() => {
        assert.equal(fs.readFileSync(filePath, 'utf8'), buffer.getText())
      })
    })

    it('can save to a stream when the buffer has deletions (regression)', () => {
      const buffer = new TextBuffer('abc')
      buffer.setTextInRange(Range(Point(0, 1), Point(0, 2)), '')
      assert.equal(buffer.getText(), 'ac')

      const {path: filePath} = temp.openSync()
      const stream = fs.createWriteStream(filePath)

      return buffer.save(stream).then(() => {
        assert.equal(fs.readFileSync(filePath, 'utf8'), buffer.getText())
      })
    })

    describe('error handling', () => {
      it('rejects with an error if the path points to a directory', (done) => {
        const buffer = new TextBuffer()
        const filePath = temp.mkdirSync()

        buffer.setText('hello')
        assert.ok(buffer.isModified())

        return buffer.save(filePath)
          .then(() => {
            done(new Error('Expected an error'))
          })
          .catch((error) => {
            assert.include(error.message, ' open ')
            assert.equal(error.code, isWindows ? 'EACCES' : 'EISDIR')
            assert.equal(error.path, filePath)
            assert.ok(buffer.isModified())
            done()
          })
      })

      it('rejects with an error if the path is a circular symlink', (done) => {
        const tempDir = temp.mkdirSync()
        const filePath = path.join(tempDir, 'one')
        const otherPath = path.join(tempDir, 'two')
        fs.symlinkSync(filePath, otherPath)
        fs.symlinkSync(otherPath, filePath)

        const buffer = new TextBuffer()

        buffer.setText('hello')
        assert.ok(buffer.isModified())

        return buffer.save(filePath)
          .then(() => {
            done(new Error('Expected an error'))
          })
          .catch((error) => {
            assert.include(error.message, ' open ')
            assert.equal(error.code, isWindows ? 'EINVAL' : 'ELOOP')
            assert.equal(error.path, filePath)
            assert.ok(buffer.isModified())
            done()
          })
      })

      it('rejects if neither the text nor the replacement character can be represented in the given encoding', (done) => {
        const buffer = new TextBuffer('💪💪💪')
        const {path: filePath} = temp.openSync()
        return buffer.save(filePath, 'iso88591')
          .then(() => {
            done(new Error('Expected an error'))
          })
          .catch((error) => {
            assert.include(error.message, ' write ')
            assert.equal(error.code, 'EILSEQ')
            assert.equal(error.path, filePath)
            done()
          })
      })

      it('rejects with an error if writing to a stream fails', (done) => {
        const tempDir = temp.mkdirSync()
        const filePath = path.join(tempDir, 'one')
        const otherPath = path.join(tempDir, 'two')
        fs.symlinkSync(filePath, otherPath)
        fs.symlinkSync(otherPath, filePath)

        const buffer = new TextBuffer('abcd')
        buffer.setText('efg')
        assert.ok(buffer.isModified())

        const stream = new Writable({
          write(chunk, encoding, callback) {
            process.nextTick(() => callback(new Error('Could not write to stream')))
          }
        })

        buffer.save(stream)
          .then(() => {
            done(new Error('Expected a rejection'))
          })
          .catch((error) => {
            assert.equal(error.message, 'Could not write to stream')
            assert.ok(buffer.isModified())
            done()
          })
      })

      it('rejects with an error if closing the stream fails', (done) => {
        const tempDir = temp.mkdirSync()
        const filePath = path.join(tempDir, 'one')
        const otherPath = path.join(tempDir, 'two')
        fs.symlinkSync(filePath, otherPath)
        fs.symlinkSync(otherPath, filePath)

        const buffer = new TextBuffer('abcd')
        buffer.setText('efg')
        assert.ok(buffer.isModified())

        const stream = new Writable({
          write(chunk, encoding, callback) {
            callback()
          }
        })

        stream.end = function () {
          process.nextTick(() => {
            this.emit('error', new Error('Could not close stream'))
            this.emit('finish')
          })
        }

        buffer.save(stream)
          .then(() => {
            done(new Error('Expected a rejection'))
          })
          .catch((error) => {
            assert.equal(error.message, 'Could not close stream')
            assert.ok(buffer.isModified())
            done()
          })
      })
    })
  })

  describe('.isModified', () => {
    it('indicates whether the buffer changed since its construction', () => {
      const buffer = new TextBuffer('abc')
      assert.notOk(buffer.isModified())

      buffer.setTextInRange(Range(Point(0, 2), Point(0, 2)), ' ')
      assert.ok(buffer.isModified())

      buffer.setText('abc')
      assert.notOk(buffer.isModified())
    })

    it('reports a deleted-then-retyped character as unmodified', () => {
      const buffer = new TextBuffer('abc')
      buffer.setTextInRange(Range(Point(0, 1), Point(0, 2)), '')
      assert.ok(buffer.isModified())
      buffer.setTextInRange(Range(Point(0, 1), Point(0, 1)), 'b')
      assert.equal(buffer.getText(), 'abc')
      assert.notOk(buffer.isModified())
    })

    it('detects changes that shift base text to a new offset without changing the length', () => {
      const buffer = new TextBuffer('abc')
      buffer.setTextInRange(Range(Point(0, 0), Point(0, 1)), '')
      buffer.setTextInRange(Range(Point(0, 2), Point(0, 2)), 'c')
      assert.equal(buffer.getText(), 'bcc')
      assert.ok(buffer.isModified())

      const buffer2 = new TextBuffer('hello world')
      buffer2.setTextInRange(Range(Point(0, 0), Point(0, 1)), '')
      buffer2.setTextInRange(Range(Point(0, 10), Point(0, 10)), 'd')
      assert.equal(buffer2.getText(), 'ello worldd')
      assert.ok(buffer2.isModified())
    })
  })

  describe('.setTextInRange', () => {
    it('mutates the buffer', () => {
      const buffer = new TextBuffer()

      buffer.setText('abc\ndef\nghi')
      assert.equal(buffer.getText(), 'abc\ndef\nghi')

      buffer.setTextInRange(Range(Point(0, 2), Point(1, 1)), 'Y')
      assert.equal(buffer.getText(), 'abYef\nghi')

      buffer.setTextInRange(Range(Point(0, 1), Point(5, 5)), 'O')
      assert.equal(buffer.getText(), 'aO')
    })

    it('causes .isModified to return false when the original text is restored', () => {
      const buffer = new TextBuffer('abc\ndef')
      assert.equal(buffer.isModified(), false)

      buffer.setTextInRange(Range(Point(0, 2), Point(1, 1)), '!')
      assert.equal(buffer.getText(), 'ab!ef')
      assert.equal(buffer.isModified(), true)

      buffer.setTextInRange(Range(Point(0, 2), Point(0, 3)), 'c\nd')
      assert.equal(buffer.getText(), 'abc\ndef')
      assert.equal(buffer.isModified(), false)

      buffer.setText('ok')
      assert.equal(buffer.getText(), 'ok')
      assert.equal(buffer.isModified(), true)

      buffer.setText('abc\ndef')
      assert.equal(buffer.getText(), 'abc\ndef')
      assert.equal(buffer.isModified(), false)
    })
  })

  describe('.getCharacterAtPosition', () => {
    it('return a character at the given position', () => {
      const buffer = new TextBuffer()
      buffer.setText('abc\ndef\nghi')
      assert.equal(buffer.getCharacterAtPosition(Point(0, 0)), 'a')
      assert.equal(buffer.getCharacterAtPosition(Point(0, 1)), 'b')
      assert.equal(buffer.getCharacterAtPosition(Point(0, 3)), '\n')
      assert.equal(buffer.getCharacterAtPosition(Point(0, 100)), '\n')
      assert.equal(buffer.getCharacterAtPosition(Point(2, 0)), 'g')
      assert.equal(buffer.getCharacterAtPosition(Point(3, 0)), '\u0000')
    })
  })

  describe('.getTextInRange', () => {
    it('reads substrings from the buffer', () => {
      const buffer = new TextBuffer()
      buffer.setText('abc\ndef\nghi')
      assert.equal(buffer.getTextInRange(Range(Point(0, 1), Point(0, 2))), 'b')
      assert.equal(buffer.getTextInRange(Range(Point(0, 1), Point(1, 2))), 'bc\nde')
      assert.equal(buffer.getTextInRange(Range(Point(0, 1), Point(2, 8))), 'bc\ndef\nghi')

      assert.equal(buffer.getTextInRange(Range(Point(-Infinity, -Infinity), Point(0, Infinity))), 'abc')
      assert.equal(buffer.getTextInRange(Range(Point(1, -Infinity), Point(1, Infinity))), 'def')

      assert.equal(buffer.getTextInRange(Range(Point(3, 0), Point(5, 5))), '')
    })
  })

  describe('.lineForRow, .lineLengthForRow, and .lineEndingForRow', () => {
    it('returns the properties of the given line of text', () => {
      const buffer = new TextBuffer('abc\r\ndefg\n\r\nhijkl\n\n')
      buffer.setTextInRange(Range(Point(1, 1), Point(1, 2)), 'EEE')

      assert.equal(buffer.lineForRow(0), 'abc')
      assert.equal(buffer.lineForRow(1), 'dEEEfg')
      assert.equal(buffer.lineForRow(2), '')
      assert.equal(buffer.lineForRow(3), 'hijkl')
      assert.equal(buffer.lineForRow(4), '')
      assert.equal(buffer.lineForRow(5), '')
      assert.equal(buffer.lineForRow(6), undefined)

      assert.equal(buffer.lineLengthForRow(0), 3)
      assert.equal(buffer.lineLengthForRow(1), 6)
      assert.equal(buffer.lineLengthForRow(2), 0)
      assert.equal(buffer.lineLengthForRow(3), 5)
      assert.equal(buffer.lineLengthForRow(4), 0)
      assert.equal(buffer.lineLengthForRow(5), 0)
      assert.equal(buffer.lineLengthForRow(6), undefined)

      assert.equal(buffer.lineEndingForRow(0), '\r\n')
      assert.equal(buffer.lineEndingForRow(1), '\n')
      assert.equal(buffer.lineEndingForRow(2), '\r\n')
      assert.equal(buffer.lineEndingForRow(3), '\n')
      assert.equal(buffer.lineEndingForRow(4), '\n')
      assert.equal(buffer.lineEndingForRow(5), '')
      assert.equal(buffer.lineEndingForRow(6), undefined)
    })
  })

  describe('.getLength, .getExtent, and .getLineCount', () => {
    it('returns the total length and total extent of the text', () => {
      const buffer = new TextBuffer()
      assert.equal(buffer.getLength(), 0)
      assert.deepEqual(buffer.getExtent(), Point(0, 0))
      assert.equal(buffer.getLineCount(), 1)

      buffer.setText('abc\r\ndefg\n\r\nhijkl')
      assert.equal(buffer.getLength(), buffer.getText().length)
      assert.deepEqual(buffer.getExtent(), Point(3, 5))
      assert.equal(buffer.getLineCount(), 4)
    })
  })

  describe('.characterIndexForPosition and .positionForCharacterIndex', () => {
    it('returns the character index for the given position', () => {
      const buffer = new TextBuffer()
      buffer.setText('abc\r\ndefg\n\r\nhijkl')

      assert.equal(buffer.characterIndexForPosition(Point(0, 2)), 2)
      assert.deepEqual(buffer.positionForCharacterIndex(2), Point(0, 2))
      assert.equal(buffer.characterIndexForPosition(Point(0, 3)), 3)
      assert.deepEqual(buffer.positionForCharacterIndex(3), Point(0, 3))
      assert.equal(buffer.characterIndexForPosition(Point(0, 4)), 3)
      assert.equal(buffer.characterIndexForPosition(Point(0, Infinity)), 3)
      assert.deepEqual(buffer.positionForCharacterIndex(4), Point(0, 3))
      assert.equal(buffer.characterIndexForPosition(Point(1, 0)), 5)
      assert.deepEqual(buffer.positionForCharacterIndex(5), Point(1, 0))
      assert.equal(buffer.characterIndexForPosition(Point(1, 1)), 6)
      assert.deepEqual(buffer.positionForCharacterIndex(6), Point(1, 1))

      assert.equal(buffer.characterIndexForPosition(Point(-1, -1)), 0)
      assert.deepEqual(buffer.positionForCharacterIndex(-1), Point(0, 0))
    })
  })

  describe('.baseTextDigest', () => {
    if (!TextBuffer.prototype.baseTextDigest) return

    it('returns a hash of the base text', () => {
      const buffer = new TextBuffer('abc\r\ndefg\n\r\nhijkl')
      const digest1 = buffer.baseTextDigest()

      buffer.setTextInRange(Range(Point(0, 0), Point(0, 1)), 'A')
      assert.equal(buffer.baseTextDigest(), digest1)

      const buffer2 = new TextBuffer('abc\r\ndefg\n\r\nhijkl')
      assert.equal(buffer2.baseTextDigest(), digest1)
    })
  })

  describe('.serializeChanges and .deserializeChanges', () => {
    if (!TextBuffer.prototype.serializeChanges) return

    it('allows the outstanding changes to be serialized and restored', () => {
      const buffer = new TextBuffer('abc')
      buffer.setTextInRange(Range(Point(0, 0), Point(0, 0)), '\n')
      buffer.setTextInRange(Range(Point(1, 3), Point(1, 3)), 'D')
      assert.equal(buffer.getText(), '\nabcD')

      const changes = buffer.serializeChanges()
      const buffer2 = new TextBuffer('123')
      assert.equal(buffer2.getText(), '123')
      buffer2.deserializeChanges(changes)
      assert.equal(buffer2.getText(), '\n123D')
    })
  })

  describe('.find (sync and async)', () => {
    it('returns the range of the first match with the given pattern', async () => {
      const buffer = new TextBuffer('abc\ndef')
      buffer.setTextInRange(Range(Point(0, 0), Point(0, 0)), '1')
      buffer.setTextInRange(Range(Point(0, 3), Point(0, 4)), '2')
      assert.equal(buffer.getText(), '1ab2\ndef')

      assert.deepEqual(buffer.findSync('b2'), Range(Point(0, 2), Point(0, 4)))
      assert.deepEqual(buffer.findSync('bc'), null)
      assert.deepEqual(buffer.findSync('^d'), Range(Point(1, 0), Point(1, 1)))

      assert.deepEqual(await buffer.find('b2'), Range(Point(0, 2), Point(0, 4)))
      assert.deepEqual(await buffer.find('bc'), null)
      assert.deepEqual(await buffer.find('^d'), Range(Point(1, 0), Point(1, 1)))
    })

    it('throws an exception if an invalid pattern is passed', async () => {
      const buffer = new TextBuffer('abc\ndef')

      try {
        buffer.findSync('[')
        assert(false, 'Expected an exception')
      } catch (error) {
        assert.match(error.message, /missing terminating ] for character class/)
      }

      try {
        await buffer.find('[')
        assert(false, 'Expected an exception')
      } catch (error) {
        assert.match(error.message, /missing terminating ] for character class/)
      }
    })

    it('can be called repeatedly with the same RegExp to avoid recompiling the RegExp', async () => {
      const buffer = new TextBuffer('abc\ndef')

      const regex = /b/
      assert.deepEqual(buffer.findSync(regex), Range(Point(0, 1), Point(0, 2)))
      assert.deepEqual(await buffer.find(regex), Range(Point(0, 1), Point(0, 2)))

      buffer.setTextInRange(Range(Point(0, 0), Point(0, 0)), ' ')
      assert.deepEqual(buffer.findSync(regex), Range(Point(0, 2), Point(0, 3)))
      assert.deepEqual(await buffer.find(regex), Range(Point(0, 2), Point(0, 3)))

      buffer.setTextInRange(Range(Point(0, 0), Point(0, 0)), ' ')
      assert.deepEqual(buffer.findSync(regex), Range(Point(0, 3), Point(0, 4)))
      assert.deepEqual(await buffer.find(regex), Range(Point(0, 3), Point(0, 4)))
    })

    it('supports regexes with unicode escape sequences', () => {
      const buffer = new TextBuffer('åå é')
      assert.equal('\u00e5', 'å')
      assert.deepEqual(buffer.findSync('\u00e5+'), Range(Point(0, 0), Point(0, 2)))
      assert.deepEqual(buffer.findSync(/\u00e5+/), Range(Point(0, 0), Point(0, 2)))

      // Like with JS regexes, invalid unicode escape sequences just match their literal content.
      assert.equal(buffer.findSync(/\uxxxx/), null)
      buffer.setText('a \\uxxxx b')
      assert.deepEqual(buffer.findSync(/\uxxxx/), Range(Point(0, 2), Point(0, 8)))

      assert.deepEqual(buffer.findSync(/\uxxx/), Range(Point(0, 2), Point(0, 7)))
      assert.deepEqual(buffer.findSync(/\uxx/), Range(Point(0, 2), Point(0, 6)))

      // Escaped "\\u" sequences match literal "\u"
      buffer.setText('a \\u00e5 b')
      assert.deepEqual(buffer.findSync(/\\u00e5/), Range(Point(0, 2), Point(0, 8)))
    })
  })

  describe('.findInRange (sync and async)', () => {
    it('returns the range of the first match in the given range', async () => {
      const buffer = new TextBuffer('abc def\nghi jkl\n')
      buffer.setTextInRange(Range(Point(0, 1), Point(0, 2)), 'B')
      buffer.setTextInRange(Range(Point(1, 2), Point(1, 3)), 'F')

      assert.deepEqual(
        buffer.findInRangeSync(/\w+/, Range(Point(0, 1), Point(1, 2))),
        Range(Point(0, 1), Point(0, 3)))
      assert.deepEqual(
        await buffer.findInRange(/\w+/, Range(Point(0, 1), Point(1, 2))),
        Range(Point(0, 1), Point(0, 3)))
      assert.deepEqual(
        buffer.findInRangeSync(/j\w*/, Range(Point(0, 0), Point(1, 6))),
        Range(Point(1, 4), Point(1, 6)))
      assert.deepEqual(
        await buffer.findInRange(/j\w*/, Range(Point(0, 0), Point(1, 6))),
        Range(Point(1, 4), Point(1, 6)))
    })
  })

  describe('.findAll (sync and async)', () => {
    it('returns the ranges of all matches of the given pattern', async () => {
      const buffer = new TextBuffer('abcd')
      buffer.setTextInRange(Range(Point(0, 1), Point(0, 1)), '1')
      buffer.setTextInRange(Range(Point(0, 3), Point(0, 3)), '2')
      assert.equal(buffer.getText(), 'a1b2cd')

      assert.deepEqual(buffer.findAllSync(/\d[a-z]/), [
        Range(Point(0, 1), Point(0, 3)),
        Range(Point(0, 3), Point(0, 5)),
      ])
      assert.deepEqual(await buffer.findAll(/\d[a-z]/), [
        Range(Point(0, 1), Point(0, 3)),
        Range(Point(0, 3), Point(0, 5)),
      ])
    })

    it('handles empty matches before CRLF line endings (regression)', () => {
      const buffer = new TextBuffer('abc def\r\n\r\nghi jkl\r\n\r\n')

      assert.deepEqual(buffer.findAllSync(/^[ \t\r]*$/), [
        Range(Point(1, 0), Point(1, 0)),
        Range(Point(3, 0), Point(3, 0)),
        Range(Point(4, 0), Point(4, 0))
      ])
    })

    it('handles patterns that match the empty string (regression)', () => {
      const buffer = new TextBuffer('aaab\nab\nb')
      assert.deepEqual(buffer.findAllSync(/^a*/), [
        Range(Point(0, 0), Point(0, 3)),
        Range(Point(1, 0), Point(1, 1)),
        Range(Point(2, 0), Point(2, 0))
      ])

      buffer.setText('aaab\nab\nb\n')
      assert.deepEqual(buffer.findAllSync(/^a*/), [
        Range(Point(0, 0), Point(0, 3)),
        Range(Point(1, 0), Point(1, 1)),
        Range(Point(2, 0), Point(2, 0)),
        Range(Point(3, 0), Point(3, 0)),
      ])
    })

    it('handles patterns with lookahead that span several chunks', () => {
      const buffer = new TextBuffer('abcdefghi')
      buffer.setTextInRange(Range(Point(0, 3), Point(0, 3)), 'ABC')
      buffer.setTextInRange(Range(Point(0, 9), Point(0, 9)), 'DEF')
      buffer.setTextInRange(Range(Point(0, 15), Point(0, 15)), 'GHI')
      console.log(buffer.getText())

      assert.deepEqual(buffer.findAllSync(/(cA|Cd)(?=\w+)/), [
        Range(Point(0, 2), Point(0, 4)),
        Range(Point(0, 5), Point(0, 7))
      ])
    })

    it('handles the case-insensitive flag', () => {
      const buffer = new TextBuffer('aB\nab\nac')

      assert.deepEqual(buffer.findAllSync(/ab/i), [
        Range(Point(0, 0), Point(0, 2)),
        Range(Point(1, 0), Point(1, 2)),
      ])
    })

    it('returns the same results as a reference implementation', () => {
      for (let i = 0; i < 3; i++) {
        const generateSeed = Random.create()
        let seed = generateSeed(MAX_INT32)
        const random = new Random(seed)
        console.log('Seed: ', seed);

        const testDocument = new TestDocument(seed)
        const buffer = new TextBuffer(testDocument.getText())

        for (let j = 0; j < 10; j++) {
          const {start, deletedExtent, insertedText} = testDocument.performRandomSplice()
          buffer.setTextInRange(
            {start, end: traverse(start, deletedExtent)},
            insertedText
          )
        }

        assert.equal(buffer.getText(), testDocument.getText())

        const regexes = [
          /^\w+/mg,
          /[ \t]+$/mg,
          /\w{3}\n\w/mg,
          /[g-z]+\n\s*[a-f]+/mg,
          /[a-f]+(?=\w+)/mg,
        ]

        for (let j = 0; j < 10; j++) {
          let regex
          if (random(2)) {
            regex = regexes[random(regexes.length)]
          } else {
            const {start, end} = testDocument.buildRandomRange()
            let substring = testDocument.getTextInRange(start, end)
            if (substring === '') substring += '.'
            regex = new RegExp(substring, 'g')
          }

          if (random(2)) {
            const expectedRanges = testDocument.searchAll(regex)
            const actualRanges = buffer.findAllSync(regex)
            assert.deepEqual(actualRanges, expectedRanges, `Regex: ${regex}, text: ${testDocument.getText()}, j: ${j}`)
          } else {
            const rowCount = testDocument.getExtent().row
            const [startRow, endRow] = [random(rowCount), random(rowCount)].sort((a, b) => a - b)
            const searchRange = {start: {row: startRow, column: 0}, end: {row: endRow, column: Infinity}}
            const expectedRanges = testDocument.searchAllInRange(searchRange, regex)
            const actualRanges = buffer.findAllInRangeSync(regex, searchRange)
            assert.deepEqual(actualRanges, expectedRanges, `Regex: ${regex}, range: ${JSON.stringify(searchRange)}, text: ${testDocument.getText()}`)
          }
        }
      }
    })

    it('can be called repeatedly between buffer mutations without harming performance', () => {
      let seed = Date.now()
      const random = new Random(seed)

      let text = ''
      for (let i = 0; i < 10000; i++) {
        text += words[random.intBetween(0, words.length)]
        text += random(5) === 0 ? '\n' : ' '
      }

      const buffer = new TextBuffer(text + '\n')
      const promises = []

      for (let i = 0; i < 25; i++) {
        const row = random(buffer.getLineCount())
        const column = random(buffer.lineLengthForRow(row))
        const position = {row, column}
        buffer.setTextInRange({start: position, end: position}, 'x')
        buffer.lineLengthForRow(row)
        promises.push(buffer.findAll(/e/))
      }

      return Promise.all(promises)
    })
  })

  describe('.findAllInRange (sync and async)', () => {
    it('returns the ranges of all matches of the given pattern within the given range', async () => {
      const buffer = new TextBuffer('abc def\nghi jkl\n')

      assert.deepEqual(buffer.findAllInRangeSync(/\w+/, Range(Point(0, 1), Point(1, 2))), [
        Range(Point(0, 1), Point(0, 3)),
        Range(Point(0, 4), Point(0, 7)),
        Range(Point(1, 0), Point(1, 2))
      ])
      assert.deepEqual(await buffer.findAllInRange(/\w+/, Range(Point(0, 1), Point(1, 2))), [
        Range(Point(0, 1), Point(0, 3)),
        Range(Point(0, 4), Point(0, 7)),
        Range(Point(1, 0), Point(1, 2))
      ])
    })

    it('handles the ^ and $ anchors properly', () => {
      const buffer = new TextBuffer('abc\ndefg\nhijkl')

      assert.deepEqual(buffer.findAllInRangeSync(/^\w/, Range(Point(0, 1), Point(1, 2))), [
        Range(Point(1, 0), Point(1, 1))
      ])
      assert.deepEqual(buffer.findAllInRangeSync(/\w$/, Range(Point(0, 1), Point(1, 2))), [
        Range(Point(0, 2), Point(0, 3))
      ])
      assert.deepEqual(buffer.findAllInRangeSync(/\w$/, Range(Point(2, 1), Point(2, 5))), [
        Range(Point(2, 4), Point(2, 5))
      ])
      assert.deepEqual(buffer.findAllInRangeSync(/\w$/, Range(Point(2, 1), Point(2, Infinity))), [
        Range(Point(2, 4), Point(2, 5))
      ])
      assert.deepEqual(buffer.findAllInRangeSync(/\w*$/, Range(Point(1, 0), Point(1, Infinity))), [
        Range(Point(1, 0), Point(1, 4))
      ])
    })

    it('handles the ^ and $ anchors properly (CRLF line endings)', () => {
      const buffer = new TextBuffer('abc\r\ndefg\r\nhijkl')

      assert.deepEqual(buffer.findAllInRangeSync(/^\w/, Range(Point(0, 1), Point(1, 2))), [
        Range(Point(1, 0), Point(1, 1))
      ])
      assert.deepEqual(buffer.findAllInRangeSync(/\w\r?$/, Range(Point(0, 1), Point(1, 2))), [
        Range(Point(0, 2), Point(0, 3))
      ])
      assert.deepEqual(buffer.findAllInRangeSync(/\w\r?$/, Range(Point(2, 1), Point(2, 5))), [
        Range(Point(2, 4), Point(2, 5))
      ])
      assert.deepEqual(buffer.findAllInRangeSync(/\w\r?$/, Range(Point(2, 1), Point(2, Infinity))), [
        Range(Point(2, 4), Point(2, 5))
      ])
    })

    it('does not skip empty rows', async () => {
      const buffer = new TextBuffer('\n\n\n\n\n')

      assert.deepEqual(buffer.findAllInRangeSync(/^.*$/, Range(Point(0, 0), Point(5, 0))), [
        Range(Point(0, 0), Point(0, 0)),
        Range(Point(1, 0), Point(1, 0)),
        Range(Point(2, 0), Point(2, 0)),
        Range(Point(3, 0), Point(3, 0)),
        Range(Point(4, 0), Point(4, 0)),
        Range(Point(5, 0), Point(5, 0))
      ])
    })

    it('does not match \\r with .', () => {
      const buffer = new TextBuffer('\r')
      assert.lengthOf(buffer.findAllInRangeSync(/./, Range(Point(0, 0), Point(Infinity, Infinity))), 0)
    })

    it('handles empty lines with CRLF line endings (regression)', () => {
      const buffer = new TextBuffer('abc\r\ndef\r\nghi\r\n')
      buffer.setTextInRange(Range(Point(1, 0), Point(1, Infinity)), '')
      buffer.findAllInRangeSync(/(?:abc)*/, Range(Point(1, 0), Point(2, 0)))
    })

    it('uses unicode properties for case equivalence', () => {
      const buffer = new TextBuffer('--- Április ---')
      assert.deepEqual(buffer.findAllInRangeSync(/április/iu, Range(Point(0, 0), Point(Infinity, Infinity))), [
        Range(Point(0, 4), Point(0, 11))
      ])
    })
  })

  describe('.findAndMarkAllSync', () => {
    it('stores all of the matching ranges in the given marker index', () => {
      const markerIndex = new MarkerIndex()
      const buffer = new TextBuffer('abc def\nghi jkl\n')
      const count = buffer.findAndMarkAllSync(markerIndex, 5, true, /\w+/)
      assert.equal(count, 4)
      assert.deepEqual(markerIndex.dump(), {
        5: {start: {column: 0, row: 0}, end: {column: 3, row: 0}},
        6: {start: {column: 4, row: 0}, end: {column: 7, row: 0}},
        7: {start: {column: 0, row: 1}, end: {column: 3, row: 1}},
        8: {start: {column: 4, row: 1}, end: {column: 7, row: 1}}
      })
    })
  })

  describe('.findWordsWithSubsequence and .findWordsWithSubsequenceInRange', () => {
    it('doesn\'t crash intermittently', () => {
      let buffer;
      let promises = []
      for (let k = 0; k < 100; k++) {
        buffer = new TextBuffer('abc')
        promises.push(
          buffer.findWordsWithSubsequence('a', '', 10)
        )
      }
      return Promise.all(promises)
    })

    it('doesn\'t crash when a job is cancelled', async () => {
      function randomChar () {
        const chars = "abcdefghijklmnopqrstuvwxyz ";
        return chars[Math.floor(Math.random() * chars.length)];
      }
      let buffer = new TextBuffer(`lorem ipsum dolor sit amet, consecuetur adipiscing elit`)
      // This test triggers a known segfault scenario in which a
      // `FindWordsWithSubsequenceInRangeWorker` is created and then needs to
      // be cancelled because of a subsequent call to `set_text_in_range`. Just
      // like the test above, this one will either pass without making any
      // assertions… or crash.
      for (let k = 0; k < 100; k++) {
        let ch = randomChar()
        buffer.findWordsWithSubsequence('lor', '(){} :;,$@%', 20)
        buffer.setTextInRange({ start: { row: 0, column: 8 }, end: { row: 0, column: 9 } }, ch)
        await wait(Math.round(Math.random() * 20))
      }
    })

    it('resolves with all words matching the given query', () => {
      const buffer = new TextBuffer('banana bandana ban_ana bandaid band bNa\nbanana')
      return buffer.findWordsWithSubsequence('bna', '_', 4).then((result) => {
        assert.deepEqual(result, [
          {
            score: 29,
            matchIndices: [0, 1, 2 ],
            positions: [{row: 0, column: 36}],
            word: "bNa"
          },
          {
            score: 16,
            matchIndices: [0, 2, 4],
            positions: [{row: 0, column: 15}],
            word: "ban_ana"
          },
          {
            score: 12,
            matchIndices: [0, 2, 3],
            positions: [{row: 0, column: 0}, {row: 1, column: 0}],
            word: "banana"
          },
          {
            score: 7,
            matchIndices: [0, 5, 6],
            positions: [{row: 0, column: 7}],
            word: "bandana"
          }
        ])
      })
    })

    it('resolves with all words matching the given query and range', () => {
      const buffer = new TextBuffer('banana bandana ban_ana bandaid band bNa\nbanana')
      const range = {start: {column: 0, row: 0}, end: {column: 22, row: 0}}
      return buffer.findWordsWithSubsequenceInRange('bna', '_', 4, range).then((result) => {
        assert.deepEqual(result, [
          {
            score: 16,
            matchIndices: [0, 2, 4],
            positions: [{row: 0, column: 15}],
            word: "ban_ana"
          },
          {
            score: 12,
            matchIndices: [0, 2, 3],
            positions: [{row: 0, column: 0}],
            word: "banana"
          },
          {
            score: 7,
            matchIndices: [0, 5, 6],
            positions: [{row: 0, column: 7}],
            word: "bandana"
          }
        ])
      })
    })

    it('prioritizes words in which beginnings of subwords match the query', async () => {
      const buffer = new TextBuffer(`
        leading_mismatch_penalty
        partial_match_position
        clampedRange
      `)

      assert.deepEqual((await buffer.findWordsWithSubsequence('lmp', '_', 3)).map(({word}) => word), [
        'leading_mismatch_penalty',
        'partial_match_position',
        'clampedRange',
      ])
    })

    it('prioritizes words in which consecutive letters match the query', async () => {
      const buffer = new TextBuffer(`
        deserialize
        deserializer
        savePromise
        savePromises
      `)

      assert.deepEqual((await buffer.findWordsWithSubsequence('seri', '_', 4)).map(({word}) => word), [
        'deserialize',
        'deserializer',
        'savePromise',
        'savePromises',
      ])
    })

    it('does not compute matches for words longer than 80 characters', () => {
      const buffer = new TextBuffer('eyJ2ZXJzaW9uIjozLCJzb3VyY2VzIjpbIi4uLy4uL2xpYi9jb252ZXJ0LmpzIl0sIm5hbWVzIjpbImxzi')
      const buffer2 = new TextBuffer('eyJ2ZXJzaW9uIjozLCJzb3VyY2VzIjpbIi4uLy4uL2xpYi9jb252ZXJ0LmpzIl0sIm5hbWVzIjpbImxz')
      return buffer.findWordsWithSubsequence('eyJ', '', 1).then(results => {
        assert.equal(results.length, 0)
        return buffer2.findWordsWithSubsequence('eyJ', '', 1).then(results => {
          assert.equal(results.length, 1)
        })
      })
    })

    it('can be called repeatedly between buffer mutations without harming performance', () => {
      let seed = Date.now()
      const random = new Random(seed)

      let text = ''
      for (let i = 0; i < 1000; i++) {
        text += words[random.intBetween(0, words.length)]
        text += random(5) === 0 ? '\n' : ' '
      }

      const buffer = new TextBuffer(text + '\n')
      const promises = []

      const row = random(buffer.getLineCount())
      const column = random(buffer.lineLengthForRow(row))
      const position = {row, column}
      buffer.setTextInRange({start: position, end: position}, ' ')
      position.column++

      // Simulate typing one character repeatedly
      let query = ''
      for (let i = 0; i < 100; i++) {
        buffer.setTextInRange({start: position, end: position}, 'x')
        query += 'x'
        const text = buffer.getText()
        promises.push(buffer.findWordsWithSubsequence(query, '', 1).then(matches => ({matches, text})))
      }

      return Promise.all(promises).then(subsequenceMatchResults => {
        for (const {matches, text} of subsequenceMatchResults) {
          // If the search was cancelled, `findWordsWithSubsequence` will resolve with `null`.
          if (matches) {
            const buffer = new TextBuffer(text)
            for (const match of matches) {
              for (const position of match.positions) {
                assert.equal(
                  buffer.getTextInRange({
                    start: position,
                    end: {row: position.row, column: position.column + match.word.length}}
                  ),
                  match.word
                )
              }
            }
          }
        }
      })
    })
  })

  describe('.reset', () => {
    it('sets the buffer\'s text and does not consider it modified', () => {
      const buffer = new TextBuffer('abc')
      buffer.setTextInRange(Range(Point(0, 3), Point(0, 3)), 'def')
      assert.equal(buffer.getText(), 'abcdef')
      assert.ok(buffer.isModified())

      buffer.reset('g')
      assert.equal(buffer.getText(), 'g')
      assert.notOk(buffer.isModified())
    })
  })

  describe('.hasAstral', () => {
    it('returns true on buffers that contain surrogate pairs', () => {
      const buffer = new TextBuffer('coffee 😄')
      assert.isTrue(buffer.hasAstral())
    })

    it('returns false on buffers that do not contain surrogate pairs', () => {
      const buffer = new TextBuffer('no coffee')
      assert.isFalse(buffer.hasAstral())
    })
  })

  describe('concurrent IO', function () {
    if (!TextBuffer.prototype.load) return;

    this.timeout(60 * 1000);

    it('handles multiple calls to .load at a time', () => {
      const buffer = new TextBuffer('abc')

      const emptyFilePath = temp.openSync('atom').path
      const smallFilePath = temp.openSync('atom').path
      const largeFilePath = temp.openSync('atom').path
      const smallContent = '123456789\n'.repeat(1024)
      const largeContent = smallContent.repeat(10)
      fs.writeFileSync(smallFilePath, smallContent)
      fs.writeFileSync(largeFilePath, largeContent)

      const load1 = buffer.load(emptyFilePath).then(() => {
        assert.equal(buffer.getLength(), 0)
      })

      const load2 = buffer.load(smallFilePath).then(() => {
        assert.equal(buffer.getLength(), smallContent.length)
      })

      const load3 = buffer.load(largeFilePath).then(() => {
        assert.equal(buffer.getLength(), largeContent.length)
      })

      return Promise.all([load1, load2, load3])
    })

    it('handles random concurrent IO calls', () => {
      const generateSeed = Random.create()
      let seed = generateSeed(MAX_INT32)
      const random = new Random(seed)
      const testDocument = new TestDocument(seed)

      const promises = []
      const buffer = new TextBuffer(testDocument.getText())
      let currentText = buffer.getText()

      for (let i = 0; i < 20; i++) {
        switch (random(4)) {
          case 0: {
            testDocument.performRandomSplice()
            const text = testDocument.getText()
            const filePath = temp.openSync().path
            const previousText = buffer.getText()
            const wasModified = buffer.isModified()
            fs.writeFileSync(filePath, text, 'utf8')
            promises.push(buffer.load(filePath).then(() => {
              if (!wasModified && !buffer.isModified()) {
                assert.equal(buffer.getText(), text)
                assert.notOk(buffer.isModified())
                currentText = text
              } else {
                assert.equal(buffer.getText(), currentText)
              }
            }))
            break;
          }

          case 1: {
            const text = testDocument.getText()
            const filePath = temp.openSync().path
            fs.writeFileSync(filePath, text, 'utf8')
            promises.push(buffer.load(filePath, {force: true}).then((patch) => {
              assert.equal(buffer.getText(), text)
              assert.equal(applyPatch(currentText, patch), text)
              currentText = text
              assert.notOk(buffer.isModified())
            }))
            break;
          }

          case 2: {
            const {start, deletedExtent, insertedText} = testDocument.performRandomSplice()
            buffer.setTextInRange(Range(start, traverse(start, deletedExtent)), insertedText)
            const text = buffer.getText()
            const filePath = temp.openSync().path
            currentText = text
            promises.push(buffer.save(filePath).then(() => {
              assert.equal(fs.readFileSync(filePath, 'utf8'), text)
            }))
            break;
          }

          case 3: {
            const subtext = buffer.getTextInRange(testDocument.buildRandomRange())
            const regex = new RegExp(subtext)
            const expectedRange = referenceSearch(buffer.getText(), regex)
            promises.push(buffer.find(regex).then((result) => {
              assert.deepEqual(result, expectedRange)
            }))
            break;
          }
        }
      }

      return Promise.all(promises)
    })
  })

  describe('.getTextFromCharacterIndex(index, length)', () => {
    // Reference behavior on a plain string: start exactly at `index`; take
    // `length` units, or one more if `length` would split a CRLF or a
    // surrogate pair; fewer only at the end of the text.
    const isHigh = c => c >= 0xD800 && c <= 0xDBFF
    const isLow = c => c >= 0xDC00 && c <= 0xDFFF
    const splitsPair = (text, end) =>
      end > 0 && end < text.length && (
        (text[end - 1] === '\r' && text[end] === '\n') ||
        (isHigh(text.charCodeAt(end - 1)) && isLow(text.charCodeAt(end)))
      )
    function reference (text, index, length) {
      if (length < 1 || index >= text.length) return ''
      index = Math.max(0, index)
      let end = Math.min(index + length, text.length)
      if (splitsPair(text, end)) end++
      return text.slice(index, end)
    }

    // CRLFs, lone CRs, a CR before a CRLF, surrogate pairs (one right before
    // a CRLF), and a non-BMP character on its own line.
    const TEXT = 'ab\r\ncd\re\r\r\nf😀g\r\n🎉\r\n\r\nxyz👍🏽\n\r'

    // Readers to test: the live buffer, with pending edits, and snapshots
    // of it that must keep reading their own text after later edits.
    function readers (text) {
      const buffer = new TextBuffer(text.slice(5) + 'TAIL')
      // Build `text` through edits so the reads cross patch boundaries,
      // including a CRLF split across an edit.
      const keep = buffer.getSnapshot()
      buffer.setTextInRange(Range(Point(0, 0), Point(0, 0)), text.slice(0, 3))
      buffer.setTextInRange(Range(Point(0, 3), Point(0, 3)), text.slice(3, 5))
      buffer.setTextInRange(
        Range(buffer.positionForCharacterIndex(text.length), buffer.getExtent()), ''
      )
      keep.destroy()
      assert.equal(buffer.getText(), text)
      const result = [['buffer', buffer, () => {}]]
      if (buffer.getSnapshot) {
        const snapshot = buffer.getSnapshot()
        result.push(['snapshot', snapshot, () => {
          buffer.setTextInRange(Range(Point(0, 1), Point(1, 1)), 'EDIT\r')
          buffer.setText('gone')
        }])
      }
      return result
    }

    it('matches the reference for every index and length', () => {
      for (const [name, reader, editAfter] of readers(TEXT)) {
        const check = () => {
          for (let index = -2; index <= TEXT.length + 2; index++) {
            for (let length = 0; length <= TEXT.length + 2; length++) {
              assert.equal(
                reader.getTextFromCharacterIndex(index, length),
                reference(TEXT, index, length),
                `${name}: index ${index}, length ${length}`
              )
            }
          }
        }
        check()
        editAfter()
        if (name === 'snapshot') { check(); reader.destroy() }
      }
    })

    it('starts exactly at the index, even between \\r and \\n', () => {
      const buffer = new TextBuffer('ab\r\ncd')
      assert.equal(buffer.getTextFromCharacterIndex(3, 10), '\ncd')
      assert.equal(buffer.getTextFromCharacterIndex(2, 10), '\r\ncd')
      // Between the halves of a surrogate pair, it starts with the second half.
      const emoji = new TextBuffer('a😀b')
      assert.equal(emoji.getTextFromCharacterIndex(2, 10), '\uDE00b')
    })

    it('includes one extra unit rather than end inside a CRLF or surrogate pair', () => {
      const buffer = new TextBuffer('ab\r\ncd😀e')
      assert.equal(buffer.getTextFromCharacterIndex(0, 3), 'ab\r\n')
      assert.equal(buffer.getTextFromCharacterIndex(2, 1), '\r\n')
      assert.equal(buffer.getTextFromCharacterIndex(4, 3), 'cd😀')
      assert.equal(buffer.getTextFromCharacterIndex(6, 1), '😀')
      assert.equal(buffer.getTextFromCharacterIndex(0, 2), 'ab')
    })

    it('reproduces the text exactly when read in chunks, as Tree-sitter does', () => {
      const big = (TEXT + 'line of text\n').repeat(400)
      for (const [name, reader, editAfter] of readers(big)) {
        const readAll = (chunk) => {
          let result = ''
          let pieces = 0
          for (;;) {
            const piece = reader.getTextFromCharacterIndex(result.length, chunk)
            if (piece === '') break
            assert.isFalse(splitsPair(big, result.length + piece.length), `${name}: chunk ${chunk}`)
            result += piece
            pieces++
          }
          assert.equal(result, big, `${name}: chunk ${chunk}`)
          assert.isTrue(pieces >= Math.floor(big.length / (chunk + 1)), `${name}: chunk ${chunk}: ${pieces} pieces`)
        }
        for (const chunk of [1, 2, 3, 7, 5000]) readAll(chunk)
        editAfter()
        if (name === 'snapshot') {
          for (const chunk of [1, 3, 5000]) readAll(chunk)
          reader.destroy()
        }
      }
    })

    it('returns an empty string at or past the end, and for a length below 1', () => {
      const buffer = new TextBuffer('abc')
      assert.equal(buffer.getTextFromCharacterIndex(3, 5), '')
      assert.equal(buffer.getTextFromCharacterIndex(100, 5), '')
      assert.equal(buffer.getTextFromCharacterIndex(0, 0), '')
      assert.equal(buffer.getTextFromCharacterIndex(0, -1), '')
      assert.equal(buffer.getTextFromCharacterIndex(-5, 2), 'ab')
      assert.equal(buffer.getTextFromCharacterIndex(1, 2 ** 40), 'bc')
      assert.equal(new TextBuffer('').getTextFromCharacterIndex(0, 5), '')
    })

    it('returns undefined for non-number arguments', () => {
      const buffer = new TextBuffer('abc')
      assert.isUndefined(buffer.getTextFromCharacterIndex('0', 1))
      assert.isUndefined(buffer.getTextFromCharacterIndex(0))
      if (buffer.getSnapshot) {
        const snapshot = buffer.getSnapshot()
        assert.isUndefined(snapshot.getTextFromCharacterIndex(0, null))
        snapshot.destroy()
        assert.throws(() => snapshot.getTextFromCharacterIndex(0, 1), /destroyed/)
      }
    })
  })

  // The browser (emscripten) build has no snapshots.
  if (TextBuffer.prototype.getSnapshot) describe('Snapshot', () => {
    const ORIGINAL = 'abc\ndefghi\r\njk\n\nlmnopq\nrst'

    const sampleRanges = [
      Range(Point(0, 0), Point(0, 3)),
      Range(Point(0, 1), Point(1, 2)),
      Range(Point(1, 3), Point(4, 2)),
      Range(Point(2, 0), Point(3, 0)),
      Range(Point(4, 6), Point(5, 3)),
      Range(Point(0, 0), Point(5, 3)),
      // Out-of-bounds and reversed.
      Range(Point(0, 0), Point(100, 100)),
      Range(Point(1, 50), Point(2, 1)),
      Range(Point(9, 0), Point(10, 0)),
      Range(Point(-1, -1), Point(0, 2)),
      Range(Point(3, 0), Point(1, 2)),
      Range(Point(0, 3), Point(0, 1)),
      Range(Point(100, 0), Point(4, 2)),
    ]

    // Expected values come from an untouched buffer with the same text, so
    // clipping is compared against `TextBuffer#getTextInRange` itself.
    function assertMatchesOriginal (snapshot, text) {
      const reference = new TextBuffer(text)
      for (const range of sampleRanges) {
        assert.equal(
          snapshot.getTextInRange(range),
          reference.getTextInRange(range),
          `range ${JSON.stringify(range)}`
        )
      }
      assert.equal(snapshot.getText(), text)
      assert.deepEqual(snapshot.getExtent(), reference.getExtent())
      for (let row = 0; row <= reference.getExtent().row + 1; row++) {
        assert.equal(snapshot.lineLengthForRow(row), reference.lineLengthForRow(row), `row ${row}`)
      }
    }

    it('matches the live buffer when fresh', () => {
      const buffer = new TextBuffer(ORIGINAL)
      const snapshot = buffer.getSnapshot()
      for (const range of sampleRanges) {
        assert.equal(snapshot.getTextInRange(range), buffer.getTextInRange(range))
      }
      assertMatchesOriginal(snapshot, ORIGINAL)
      snapshot.destroy()
    })

    it('keeps returning the original text after edits to the live buffer', () => {
      const buffer = new TextBuffer(ORIGINAL)
      const snapshot = buffer.getSnapshot()

      const edits = [
        [Range(Point(0, 0), Point(0, 0)), 'XX'],             // before
        [Range(Point(1, 2), Point(1, 4)), 'YYY'],            // inside
        [Range(Point(5, 3), Point(5, 3)), 'tail'],           // after
        [Range(Point(0, 1), Point(3, 0)), 'a\nb\r\nc\n'],    // multi-line
        [Range(Point(2, 0), Point(2, 0)), '\n\n\n'],
      ]
      for (const [range, text] of edits) {
        buffer.setTextInRange(range, text)
        assertMatchesOriginal(snapshot, ORIGINAL)
      }
      buffer.setText('')
      assert.equal(buffer.getText(), '')
      assertMatchesOriginal(snapshot, ORIGINAL)

      snapshot.destroy()
    })

    it('gives each of several overlapping snapshots its own version', () => {
      const buffer = new TextBuffer(ORIGINAL)
      const versions = []
      const snapshots = []
      const random = Random.create(42)

      for (let i = 0; i < 6; i++) {
        versions.push(buffer.getText())
        snapshots.push(buffer.getSnapshot())
        for (let j = 0; j < 5; j++) {
          const extent = buffer.getExtent()
          const start = Point(random(extent.row + 1), random(8))
          let end = Point(start.row + random(2), random(8))
          // `setTextInRange` requires an ordered range.
          if (end.row === start.row && end.column < start.column) end = start
          buffer.setTextInRange(Range(start, end), random(2) ? 'q\nr' : 'zz')
        }
      }

      snapshots.forEach((s, i) => assertMatchesOriginal(s, versions[i]))

      // Destroying some must not disturb the others.
      snapshots[1].destroy()
      snapshots[4].destroy()
      buffer.setText('gone')
      for (const i of [0, 2, 3, 5]) {
        assertMatchesOriginal(snapshots[i], versions[i])
        snapshots[i].destroy()
      }
    })

    it('treats reversed ranges like their normalized equivalents', () => {
      // These used to read out of bounds (a segfault for same-row ranges).
      const buffer = new TextBuffer(ORIGINAL)
      buffer.setTextInRange(Range(Point(1, 1), Point(1, 2)), 'EEE')
      const snapshot = buffer.getSnapshot()
      buffer.setText('changed')
      const fresh = new TextBuffer(snapshot.getText())
      for (const [a, b] of [[Point(0, 3), Point(0, 1)], [Point(3, 0), Point(1, 2)], [Point(1, 4), Point(1, 0)]]) {
        const expected = fresh.getTextInRange(Range(b, a))
        assert.equal(fresh.getTextInRange(Range(a, b)), expected)
        assert.equal(snapshot.getTextInRange(Range(a, b)), expected)
      }
      assert.equal(fresh.getTextInRange(Range(Point(0, 3), Point(0, 1))), 'bc')
      snapshot.destroy()
    })

    it('normalizes reversed ranges in searches on the live buffer and snapshots', async () => {
      // `findWordsWithSubsequenceInRange` used to abort on these.
      const buffer = new TextBuffer('abcdef abc\nxyz abd\nab')
      buffer.setTextInRange(Range(Point(1, 0), Point(1, 0)), 'acb ')
      const snapshot = buffer.getSnapshot()
      const pairs = [
        [Point(0, 5), Point(0, 1)],
        [Point(1, 6), Point(0, 2)],
        [Point(2, 2), Point(1, 0)],
      ]
      for (const [a, b] of pairs) {
        const reversed = Range(a, b), forward = Range(b, a)
        assert.deepEqual(buffer.findAllInRangeSync(/\w/, reversed), buffer.findAllInRangeSync(/\w/, forward))
        assert.deepEqual(buffer.findInRangeSync(/b/, reversed), buffer.findInRangeSync(/b/, forward))
        assert.deepEqual(await buffer.findAllInRange(/\w/, reversed), await buffer.findAllInRange(/\w/, forward))
        assert.deepEqual(
          await buffer.findWordsWithSubsequenceInRange('ab', '', 10, reversed),
          await buffer.findWordsWithSubsequenceInRange('ab', '', 10, forward)
        )
      }
      // Sanity check: a reversed range doesn't search the whole buffer.
      assert.isBelow(buffer.findAllInRangeSync(/\w/, Range(Point(0, 5), Point(0, 1))).length, 5)
      snapshot.destroy()
    })

    it('throws after destroy() instead of crashing', () => {
      const buffer = new TextBuffer(ORIGINAL)
      const snapshot = buffer.getSnapshot()
      snapshot.destroy()
      snapshot.destroy() // idempotent

      assert.throws(() => snapshot.getTextInRange(Range(Point(0, 0), Point(0, 1))), /destroyed/)
      assert.throws(() => snapshot.getText(), /destroyed/)
      assert.throws(() => snapshot.getExtent(), /destroyed/)
      assert.throws(() => snapshot.lineLengthForRow(0), /destroyed/)
    })

    // `TextBuffer#destroy` in text-buffer calls `reset('')`. With a snapshot
    // alive, `reset` must go through `set_text` rather than delete layers.
    it('survives reset() on the parent buffer', () => {
      for (const newText of ['', 'something\nelse']) {
        // A clean buffer, then one with pending edit layers below the snapshot.
        for (const edited of [false, true]) {
          const buffer = new TextBuffer(ORIGINAL)
          let expected = ORIGINAL
          if (edited) {
            const earlier = buffer.getSnapshot()
            buffer.setTextInRange(Range(Point(1, 0), Point(1, 2)), 'ZZ\n')
            earlier.destroy()
            expected = buffer.getText()
          }
          const snapshot = buffer.getSnapshot()

          buffer.reset(newText)
          assert.equal(buffer.getText(), newText)
          assertMatchesOriginal(snapshot, expected)

          buffer.setTextInRange(Range(Point(0, 0), Point(0, 0)), 'more')
          buffer.reset('')
          assertMatchesOriginal(snapshot, expected)

          snapshot.destroy()
          assert.equal(buffer.getText(), '')
          buffer.setText('after')
          assert.equal(buffer.getText(), 'after')

          // With no snapshots left, reset takes the layer-deleting path.
          buffer.reset('fresh\ntext')
          const later = buffer.getSnapshot()
          buffer.setText('')
          assertMatchesOriginal(later, 'fresh\ntext')
          later.destroy()
        }
      }
    })

    it('survives load() on the parent buffer', async function () {
      if (!TextBuffer.prototype.load) this.skip()
      const {path: filePath} = temp.openSync()
      const content = 'loaded\r\ntext\n'.repeat(5000)
      fs.writeFileSync(filePath, content)

      const buffer = new TextBuffer(ORIGINAL)
      const before = buffer.getSnapshot()
      const loading = buffer.load(filePath)
      // Taken while the load runs; the loader holds its own snapshot too.
      const during = buffer.getSnapshot()
      await loading

      assert.equal(buffer.getText(), content)
      assertMatchesOriginal(before, ORIGINAL)
      assertMatchesOriginal(during, ORIGINAL)

      buffer.setText('edited')
      before.destroy()
      assertMatchesOriginal(during, ORIGINAL)
      during.destroy()

      const after = buffer.getSnapshot()
      await buffer.load(filePath, {force: true}) // the buffer is modified
      assert.equal(buffer.getText(), content)
      assertMatchesOriginal(after, 'edited')
      after.destroy()
    })

    it('keeps its text across load() without a patch', async () => {
      const {path: filePath} = temp.openSync()
      fs.writeFileSync(filePath, 'from\ndisk')
      const buffer = new TextBuffer(ORIGINAL)
      const snapshot = buffer.getSnapshot()
      await buffer.load(filePath, {patch: false})
      assert.equal(buffer.getText(), 'from\ndisk')
      assertMatchesOriginal(snapshot, ORIGINAL)
      snapshot.destroy()
    })

    describe('.isCurrent()', () => {
      const writeTemp = (text) => {
        const {path: filePath} = temp.openSync()
        fs.writeFileSync(filePath, text)
        return filePath
      }

      it('is true for a fresh snapshot', () => {
        const snapshot = new TextBuffer(ORIGINAL).getSnapshot()
        assert.isTrue(snapshot.isCurrent())
        snapshot.destroy()
      })

      it('becomes false after any mutation, even one that changes nothing', async () => {
        const mutations = {
          'setTextInRange': b => b.setTextInRange(Range(Point(0, 1), Point(0, 1)), 'x'),
          'empty setTextInRange': b => b.setTextInRange(Range(Point(0, 1), Point(0, 1)), ''),
          'setText': b => b.setText('new'),
          'setText with the same text': b => b.setText(ORIGINAL),
          'reset': b => b.reset('new'),
          "reset('')": b => b.reset(''),
          'load (patch)': b => b.load(writeTemp('different')),
          'load (no patch)': b => b.load(writeTemp('different'), {patch: false}),
          'load (no patch, same text)': b => b.load(writeTemp(ORIGINAL), {patch: false}),
          'loadSync': b => b.loadSync(writeTemp('different'), 'UTF-8'),
        }
        for (const name in mutations) {
          const buffer = new TextBuffer(ORIGINAL)
          const snapshot = buffer.getSnapshot()
          await mutations[name](buffer)
          assert.isFalse(snapshot.isCurrent(), name)
          assertMatchesOriginal(snapshot, ORIGINAL)
          snapshot.destroy()
        }
      })

      it('becomes false after deserializeChanges', () => {
        const source = new TextBuffer(ORIGINAL)
        source.setTextInRange(Range(Point(0, 0), Point(0, 0)), 'abc')
        const serialized = source.serializeChanges()

        const buffer = new TextBuffer(ORIGINAL)
        const snapshot = buffer.getSnapshot()
        buffer.deserializeChanges(serialized)
        assert.equal(buffer.getText(), 'abc' + ORIGINAL)
        assert.isFalse(snapshot.isCurrent())
        assertMatchesOriginal(snapshot, ORIGINAL)
        snapshot.destroy()
      })

      it('stays true across calls that do not change the text', async () => {
        const buffer = new TextBuffer(ORIGINAL)
        // An edited buffer, so save() has pending changes to flush.
        buffer.setTextInRange(Range(Point(0, 0), Point(0, 0)), 'edit ')
        const snapshot = buffer.getSnapshot()
        const text = buffer.getText()

        buffer.baseTextDigest()
        buffer.isModified()
        buffer.getTextInRange(Range(Point(0, 0), Point(1, 2)))
        buffer.findSync(/e/)
        buffer.findAllSync(/e/)
        await buffer.find(/e/)
        await buffer.findAll(/e/)
        buffer.getSnapshot().destroy() // consolidates layers
        await buffer.save(temp.openSync().path)
        // Same content on disk, with a patch: the loader only flushes.
        await buffer.load(writeTemp(text), {force: true})
        assert.equal(buffer.getText(), text)

        assert.isTrue(snapshot.isCurrent())
        snapshot.destroy()
      })

      it('tracks several snapshots independently', () => {
        const buffer = new TextBuffer(ORIGINAL)
        const a = buffer.getSnapshot()
        const b = buffer.getSnapshot()
        assert.isTrue(a.isCurrent())
        assert.isTrue(b.isCurrent())

        buffer.setTextInRange(Range(Point(0, 0), Point(0, 0)), 'x')
        assert.isFalse(a.isCurrent())
        assert.isFalse(b.isCurrent())

        const c = buffer.getSnapshot()
        assert.isTrue(c.isCurrent())
        a.destroy()
        b.destroy() // consolidation must not disturb c
        assert.isTrue(c.isCurrent())
        buffer.setText('y')
        assert.isFalse(c.isCurrent())
        c.destroy()
      })

      it('throws after destroy()', () => {
        const snapshot = new TextBuffer(ORIGINAL).getSnapshot()
        snapshot.destroy()
        assert.throws(() => snapshot.isCurrent(), /destroyed/)
      })
    })

    it('rejects bad arguments', () => {
      const snapshot = new TextBuffer(ORIGINAL).getSnapshot()
      const rangeMessage = "Expected an object with 'start' and 'end' properties."
      const pointMessage = "Expected an object with 'row' and 'column' properties."
      assert.throws(() => snapshot.getTextInRange(), rangeMessage)
      assert.throws(() => snapshot.getTextInRange({start: Point(0, 0)}), rangeMessage)
      assert.throws(() => snapshot.getTextInRange({start: Point(0, 0), end: {row: 1}}), pointMessage)
      // The live buffer gives the same errors.
      const buffer = new TextBuffer(ORIGINAL)
      assert.throws(() => buffer.getTextInRange({start: Point(0, 0)}), rangeMessage)
      assert.throws(() => buffer.getTextInRange({start: {column: 0}, end: Point(0, 1)}), pointMessage)

      // Like `TextBuffer#lineLengthForRow`, a non-number row gives undefined.
      for (const row of ['x', undefined, null, {}]) {
        assert.equal(snapshot.lineLengthForRow(row), undefined)
        assert.equal(buffer.lineLengthForRow(row), undefined)
      }
      snapshot.destroy()
    })

    it('reads quickly from a large buffer with many pending layers', function () {
      this.timeout(60000)
      const line = 'x'.repeat(99) + '\n'
      const buffer = new TextBuffer(line.repeat(250000)) // ~25MB
      const snapshots = []
      const random = Random.create(7)
      // Interleave snapshots and edits to build up a few hundred layers.
      for (let i = 0; i < 300; i++) {
        snapshots.push(buffer.getSnapshot())
        const row = random(250000)
        buffer.setTextInRange(Range(Point(row, 3), Point(row, 5)), 'edit\n')
      }
      const snapshot = snapshots[0]

      const start = Date.now()
      let total = 0
      for (let i = 0; i < 5000; i++) {
        const row = random(249950)
        total += snapshot.getTextInRange(Range(Point(row, 0), Point(row + 50, 0))).length
      }
      const elapsed = Date.now() - start
      assert.equal(total, 5000 * 50 * 100)
      if (process.env.SUPERSTRING_BENCHMARK) {
        console.log(`      5000 x 5KB snapshot reads: ${elapsed}ms`)
      }
      snapshots.forEach(s => s.destroy())
    })
  })
})

function referenceSearch(text, regex) {
  const match = regex.exec(text)
  if (match) {
    const start = getExtent(text.slice(0, match.index))
    const end = traverse(start, getExtent(match[0]))
    return {start, end}
  }
  return null
}

function applyPatch(text, patch) {
  const buffer = new TextBuffer(text)
  const changes = patch.getChanges()
  for (let i = changes.length - 1; i >= 0; i--) {
    const change = changes[i]
    buffer.setTextInRange(
      Range(change.oldStart, change.oldEnd),
      change.newText
    )
  }
  return buffer.getText()
}

function toPlainObject(value) {
  return JSON.parse(JSON.stringify(value))
}

function Range(start, end) {
  return {start, end}
}

function Point(row, column) {
  return {row, column}
}
