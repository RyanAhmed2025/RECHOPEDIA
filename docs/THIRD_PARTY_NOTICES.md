# Third-party components

- **PDF.js 6.5.438** (`rechopedia/vendor/pdfjs`): Mozilla Foundation, Apache License 2.0. See the included `LICENSE` file. The stock PDF.js viewer is used to display original PDF pages in the app.
- **Tesseract.js 7.0.0** and **tesseract.js-core 7.0.0** (`rechopedia/vendor/ocr`): Apache License 2.0. See the included component license files.
- **Tesseract `eng` and `ben` fast LSTM language data** (`rechopedia/vendor/ocr/lang`): Apache License 2.0, from the official [tessdata_fast](https://github.com/tesseract-ocr/tessdata_fast) project. OCR runs locally; the models are bundled so OCR does not require a first-run download.
- **Microsoft Edge WebView2 Runtime**: The Windows 11 build uses the shared Evergreen Runtime supplied by Windows and does not redistribute the runtime or its installer. If it has been removed, install it from Microsoft's [official WebView2 download page](https://developer.microsoft.com/en-us/microsoft-edge/webview2/). The runtime remains subject to Microsoft's terms.

The PDF.js and Tesseract components are open-source projects. Rechopedia's OCR output is a machine-generated text projection for search and reading; it does not alter the source PDF.
