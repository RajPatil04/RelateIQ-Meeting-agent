import io
from datetime import datetime
from reportlab.lib.pagesizes import letter
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib import colors

def generate_meeting_brief_pdf(
    contact_name: str, 
    last_meeting: str, 
    promises: list, 
    action_items: list, 
    suggested_agenda: str
) -> bytes:
    """
    Generates a beautifully styled Pre-Meeting Brief PDF.
    Returns the PDF as a byte string.
    """
    buffer = io.BytesIO()
    
    # 1. Page Setup & Document Template
    # Letter size: 612 x 792 points. Margin: 54 points (0.75 inch) -> Printable width = 504 points.
    doc = SimpleDocTemplate(
        buffer,
        pagesize=letter,
        rightMargin=54,
        leftMargin=54,
        topMargin=54,
        bottomMargin=54
    )
    
    story = []
    
    # 2. Design Color Palette
    primary_purple = colors.HexColor("#6D28D9")  # Brand accent
    dark_gray = colors.HexColor("#1F2937")       # Text color
    light_purple_bg = colors.HexColor("#F3E8FF")  # Promises box background
    purple_border = colors.HexColor("#C084FC")    # Promises box border
    light_red_bg = colors.HexColor("#FFE4E6")     # Action items box background
    red_border = colors.HexColor("#F43F5E")       # Action items box border
    subtle_bg = colors.HexColor("#F9FAFB")        # General summary background
    subtle_border = colors.HexColor("#E5E7EB")    # General border
    
    # 3. Typography Styles
    styles = getSampleStyleSheet()
    
    title_style = ParagraphStyle(
        'BriefTitle',
        parent=styles['Heading1'],
        fontName='Helvetica-Bold',
        fontSize=22,
        leading=26,
        textColor=primary_purple,
        spaceAfter=4
    )
    
    subtitle_style = ParagraphStyle(
        'BriefSubtitle',
        parent=styles['Normal'],
        fontName='Helvetica-Bold',
        fontSize=10,
        leading=12,
        textColor=colors.HexColor("#9CA3AF"),
        spaceAfter=15
    )
    
    h2_style = ParagraphStyle(
        'BriefH2',
        parent=styles['Heading2'],
        fontName='Helvetica-Bold',
        fontSize=13,
        leading=16,
        textColor=primary_purple,
        spaceBefore=14,
        spaceAfter=6,
        keepWithNext=True
    )
    
    normal_style = ParagraphStyle(
        'BriefNormal',
        parent=styles['Normal'],
        fontName='Helvetica',
        fontSize=10,
        leading=14,
        textColor=dark_gray
    )
    
    bold_label_style = ParagraphStyle(
        'BriefLabel',
        parent=styles['Normal'],
        fontName='Helvetica-Bold',
        fontSize=9,
        leading=12,
        textColor=colors.HexColor("#4B5563")
    )
    
    meta_val_style = ParagraphStyle(
        'BriefMetaVal',
        parent=styles['Normal'],
        fontName='Helvetica',
        fontSize=9,
        leading=12,
        textColor=dark_gray
    )
    
    footer_style = ParagraphStyle(
        'BriefFooter',
        parent=styles['Normal'],
        fontName='Helvetica-Oblique',
        fontSize=8,
        leading=10,
        textColor=colors.HexColor("#9CA3AF"),
        alignment=1  # Centered
    )

    # 4. Header Bar (Brand & Type)
    header_data = [
        [
            Paragraph("NEXUS", ParagraphStyle('LogoStyle', parent=title_style, fontSize=24, textColor=primary_purple)),
            Paragraph("PRE-MEETING BRIEF", ParagraphStyle('BriefHeaderStyle', parent=title_style, fontSize=11, textColor=colors.HexColor("#4B5563"), alignment=2))
        ]
    ]
    header_table = Table(header_data, colWidths=[200, 304])
    header_table.setStyle(TableStyle([
        ('VALIGN', (0,0), (-1,-1), 'BOTTOM'),
        ('BOTTOMPADDING', (0,0), (-1,-1), 0),
    ]))
    story.append(header_table)
    story.append(Spacer(1, 4))
    
    # Header Decorative Divider Line
    divider = Table([['']], colWidths=[504], rowHeights=[2])
    divider.setStyle(TableStyle([
        ('BACKGROUND', (0,0), (-1,-1), primary_purple),
        ('BOTTOMPADDING', (0,0), (-1,-1), 0),
        ('TOPPADDING', (0,0), (-1,-1), 0),
    ]))
    story.append(divider)
    story.append(Spacer(1, 10))
    
    # 5. Metadata Block (Date, Contact Name)
    current_date = datetime.now().strftime("%B %d, %Y - %I:%M %p")
    meta_data = [
        [
            Paragraph("Active Contact:", bold_label_style),
            Paragraph(contact_name, ParagraphStyle('ContactBold', parent=meta_val_style, fontName='Helvetica-Bold', textColor=primary_purple)),
            Paragraph("Date Generated:", bold_label_style),
            Paragraph(current_date, meta_val_style)
        ]
    ]
    meta_table = Table(meta_data, colWidths=[90, 160, 95, 159])
    meta_table.setStyle(TableStyle([
        ('BACKGROUND', (0,0), (-1,-1), subtle_bg),
        ('BOX', (0,0), (-1,-1), 0.5, subtle_border),
        ('PADDING', (0,0), (-1,-1), 8),
        ('VALIGN', (0,0), (-1,-1), 'MIDDLE'),
    ]))
    story.append(meta_table)
    story.append(Spacer(1, 10))
    
    # 6. Dynamic Suggested Agenda
    story.append(Paragraph("Suggested Agenda", h2_style))
    
    agenda_paragraphs = []
    # Format the dynamic response text safely (split lines or handle formatting)
    agenda_lines = suggested_agenda.strip().split("\n")
    for line in agenda_lines:
        line = line.strip()
        if line:
            # Simple bold replacements for markdown bullet formatting
            if line.startswith(("- ", "* ", "1. ", "2. ", "3. ", "4. ", "5. ", "6. ")):
                bullet_p = Paragraph(line, ParagraphStyle('AgendaBullet', parent=normal_style, leftIndent=12, firstLineIndent=-12, spaceAfter=4))
                agenda_paragraphs.append(bullet_p)
            else:
                agenda_paragraphs.append(Paragraph(line, ParagraphStyle('AgendaPara', parent=normal_style, spaceAfter=4)))
                
    agenda_box_data = [[agenda_paragraphs]]
    agenda_table = Table(agenda_box_data, colWidths=[504])
    agenda_table.setStyle(TableStyle([
        ('BACKGROUND', (0,0), (-1,-1), subtle_bg),
        ('BOX', (0,0), (-1,-1), 0.5, subtle_border),
        ('PADDING', (0,0), (-1,-1), 12),
        ('VALIGN', (0,0), (-1,-1), 'TOP'),
    ]))
    story.append(agenda_table)
    
    # 7. Last Meeting Summary
    story.append(Paragraph("Last Meeting Summary", h2_style))
    summary_p = Paragraph(last_meeting if last_meeting else "No meeting notes recorded.", normal_style)
    summary_box_data = [[summary_p]]
    summary_table = Table(summary_box_data, colWidths=[504])
    summary_table.setStyle(TableStyle([
        ('BACKGROUND', (0,0), (-1,-1), subtle_bg),
        ('BOX', (0,0), (-1,-1), 0.5, subtle_border),
        ('PADDING', (0,0), (-1,-1), 12),
        ('VALIGN', (0,0), (-1,-1), 'TOP'),
    ]))
    story.append(summary_table)
    story.append(Spacer(1, 10))
    
    # 8. Side-by-Side: Promises & Action Items
    # Left Box: Promises (Purple Theme)
    promise_elements = [Paragraph("Pending Promises", ParagraphStyle('BoxHeaderPurp', parent=h2_style, fontSize=11, leading=14, spaceBefore=0, spaceAfter=6))]
    if not promises:
        promise_elements.append(Paragraph("<i>No pending promises found</i>", ParagraphStyle('ItalicVal', parent=normal_style, textColor=colors.HexColor("#6B7280"))))
    else:
        for p in promises:
            promise_elements.append(Paragraph(f"• {p}", ParagraphStyle('BulletP', parent=normal_style, fontSize=9.5, leading=13, spaceAfter=4, textColor=colors.HexColor("#581C87"))))
            
    promises_table = Table([[promise_elements]], colWidths=[242])
    promises_table.setStyle(TableStyle([
        ('BACKGROUND', (0,0), (-1,-1), light_purple_bg),
        ('BOX', (0,0), (-1,-1), 0.75, purple_border),
        ('PADDING', (0,0), (-1,-1), 10),
        ('VALIGN', (0,0), (-1,-1), 'TOP'),
    ]))
    
    # Right Box: Action Items (Red Theme)
    action_elements = [Paragraph("Open Action Items", ParagraphStyle('BoxHeaderRed', parent=h2_style, fontSize=11, leading=14, spaceBefore=0, spaceAfter=6, textColor=colors.HexColor("#B91C1C")))]
    if not action_items:
        action_elements.append(Paragraph("<i>No open action items found</i>", ParagraphStyle('ItalicVal2', parent=normal_style, textColor=colors.HexColor("#6B7280"))))
    else:
        for a in action_items:
            action_elements.append(Paragraph(f"• {a}", ParagraphStyle('BulletA', parent=normal_style, fontSize=9.5, leading=13, spaceAfter=4, textColor=colors.HexColor("#9F1239"))))
            
    action_table = Table([[action_elements]], colWidths=[242])
    action_table.setStyle(TableStyle([
        ('BACKGROUND', (0,0), (-1,-1), light_red_bg),
        ('BOX', (0,0), (-1,-1), 0.75, red_border),
        ('PADDING', (0,0), (-1,-1), 10),
        ('VALIGN', (0,0), (-1,-1), 'TOP'),
    ]))
    
    # Side-by-side Table layout
    side_table = Table([[promises_table, '', action_table]], colWidths=[242, 20, 242])
    side_table.setStyle(TableStyle([
        ('PADDING', (0,0), (-1,-1), 0),
        ('VALIGN', (0,0), (-1,-1), 'TOP'),
    ]))
    story.append(side_table)
    
    story.append(Spacer(1, 30))
    
    # 9. Footer Text
    story.append(Paragraph("Confidential brief generated automatically by NEXUS Meeting Intelligence Agent.", footer_style))
    
    # Build Document
    doc.build(story)
    
    pdf_bytes = buffer.getvalue()
    buffer.close()
    return pdf_bytes
