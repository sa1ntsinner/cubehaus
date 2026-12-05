# The spoken inspection calls

`en-8.mp3`, `en-12.mp3`, `ru-8.mp3` and `ru-12.mp3` are the judge's calls at 8 and 12 seconds of inspection ("Eight seconds", "Twelve seconds"; «Восемь секунд», «Двенадцать секунд»), played when Settings › Timer › calls is `Voice` (DESIGN.md section 16).

- **Made with:** Qwen3-TTS by the Qwen team, Alibaba Cloud: `Qwen/Qwen3-TTS-12Hz-1.7B-VoiceDesign` and `Qwen/Qwen3-TTS-12Hz-1.7B-Base`, run with the `qwen-tts` 0.1.1 package (torch 2.15.0, Apple GPU).
- **Licence:** the code and the model weights are Apache-2.0 (the model cards on Hugging Face and github.com/QwenLM/Qwen3-TTS). The audio is generated output, not a copy of the weights; it is distributed here under the repository's MPL-2.0.
- **Voice:** not a recording of a person and not a voice that ships with the model. It is designed from a written description, once per language: a calm male competition judge, around 40, General American English or standard Russian (the descriptions, the seeds and the reference sentences are in `tools/voice/render.py`). The Base model then says both calls of a language in that one voice.
- **Regenerate:** in a Python 3.12 virtual environment with `pip install qwen-tts==0.1.1 librosa soundfile soxr` and ffmpeg on the path:

  ```sh
  python tools/voice/render.py /tmp/voice          # reference voices and the four takes
  python tools/voice/cut.py /tmp/voice apps/web/src/voice   # cut, level, encode
  ```

  `cut.py` starts each clip on its word, keeps a 60 ms tail, levels it to −18 LUFS (true peak under −1 dBTP) and encodes 48 kHz mono MP3 at 64 kbit/s. On the Mac they were made on (Apple M2 Max, the versions above) these two commands give the shipped files byte for byte; other hardware or versions can sample differently, so check a new render before replacing the clips.
- **Not used:** no GPL or AGPL code or model, and no operating-system voice (the macOS voices may not be redistributed).
