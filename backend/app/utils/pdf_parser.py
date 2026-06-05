from pypdf import PdfReader
import io

def extract_text_from_pdf_bytes(pdf_bytes: bytes) -> str:
    """
    Extracts text content from a PDF given as raw bytes.
    """
    try:
        reader = PdfReader(io.BytesIO(pdf_bytes))
        full_text = []
        for page in reader.pages:
            text = page.extract_text()
            if text:
                full_text.append(text)
        return "\n".join(full_text)
    except Exception as e:
        raise Exception(f"Failed to parse PDF content: {str(e)}")
