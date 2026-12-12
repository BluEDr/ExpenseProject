using System.Security.Claims;
using Expenses.Api.Data;
using Expenses.Api.Models;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace Expenses.Api.Controllers;

[ApiController]
[Route("api/v1/expenses/{expenseId:guid}/attachments")]
[Authorize]
public class ExpenseAttachmentsController : ControllerBase
{
    public sealed record AttachmentResponse(
        Guid Id,
        Guid ExpenseId,
        string FileName,
        string ContentType,
        long FileSize,
        DateTime UploadedAtUtc);

    private static readonly HashSet<string> AllowedExtensions = new(StringComparer.OrdinalIgnoreCase)
    {
        ".pdf", ".jpg", ".jpeg", ".png"
    };

    private readonly AppDbContext _db;
    private readonly IConfiguration _configuration;

    public ExpenseAttachmentsController(AppDbContext db, IConfiguration configuration)
    {
        _db = db;
        _configuration = configuration;
    }

    [HttpGet]
    public async Task<ActionResult<IEnumerable<AttachmentResponse>>> List(Guid expenseId, CancellationToken cancellationToken)
    {
        var userId = User.FindFirstValue(ClaimTypes.NameIdentifier);
        if (string.IsNullOrWhiteSpace(userId))
        {
            return Unauthorized();
        }

        var attachments = await _db.ExpenseAttachments
            .AsNoTracking()
            .Where(attachment => attachment.ExpenseId == expenseId && attachment.UserId == userId)
            .OrderByDescending(attachment => attachment.UploadedAtUtc)
            .Select(attachment => new AttachmentResponse(
                attachment.Id,
                attachment.ExpenseId,
                attachment.FileName,
                attachment.ContentType,
                attachment.FileSize,
                attachment.UploadedAtUtc))
            .ToListAsync(cancellationToken);

        return Ok(attachments);
    }

    [HttpGet("{attachmentId:guid}/download")]
    public async Task<IActionResult> Download(Guid expenseId, Guid attachmentId, CancellationToken cancellationToken)
    {
        var attachment = await FindAttachmentAsync(expenseId, attachmentId, cancellationToken);
        if (attachment == null)
        {
            return NotFound("Attachment not found.");
        }

        if (!System.IO.File.Exists(attachment.StoredFilePath))
        {
            return NotFound("Attachment file not found.");
        }

        return File(System.IO.File.OpenRead(attachment.StoredFilePath), attachment.ContentType, attachment.FileName);
    }

    [HttpPost]
    [Consumes("multipart/form-data")]
    [RequestSizeLimit(20 * 1024 * 1024)]
    public async Task<ActionResult<object>> Upload(Guid expenseId, IFormFile file)
    {
        if (file == null || file.Length == 0)
        {
            return BadRequest("File is required.");
        }

        var extension = Path.GetExtension(file.FileName);
        if (string.IsNullOrWhiteSpace(extension) || !AllowedExtensions.Contains(extension))
        {
            return BadRequest("Unsupported file type.");
        }

        if (file.Length > 20 * 1024 * 1024)
        {
            return BadRequest("File is too large.");
        }

        var userId = User.FindFirstValue(ClaimTypes.NameIdentifier);
        if (string.IsNullOrWhiteSpace(userId))
        {
            return Unauthorized();
        }

        var expenseExists = await _db.Expenses
            .AsNoTracking()
            .AnyAsync(e => e.Id == expenseId && e.UserId == userId);

        if (!expenseExists)
        {
            return NotFound("Expense not found.");
        }

        var root = _configuration["Storage:AttachmentsPath"] ?? "uploads";
        var userFolder = Path.Combine(root, userId, "expenses", expenseId.ToString());
        Directory.CreateDirectory(userFolder);

        var fileName = $"{Guid.NewGuid()}{extension}";
        var filePath = Path.Combine(userFolder, fileName);

        await using var stream = System.IO.File.Create(filePath);
        await file.CopyToAsync(stream);

        var attachment = new ExpenseAttachment
        {
            Id = Guid.NewGuid(),
            ExpenseId = expenseId,
            UserId = userId,
            FileName = file.FileName,
            StoredFilePath = filePath,
            ContentType = file.ContentType ?? "application/octet-stream",
            FileSize = file.Length,
            UploadedAtUtc = DateTime.Now
        };

        _db.ExpenseAttachments.Add(attachment);
        await _db.SaveChangesAsync();

        return Ok(ToResponse(attachment));
    }

    [HttpDelete("{attachmentId:guid}")]
    public async Task<IActionResult> Delete(Guid expenseId, Guid attachmentId, CancellationToken cancellationToken)
    {
        var attachment = await FindAttachmentAsync(expenseId, attachmentId, cancellationToken);
        if (attachment == null)
        {
            return NotFound("Attachment not found.");
        }

        if (System.IO.File.Exists(attachment.StoredFilePath))
        {
            System.IO.File.Delete(attachment.StoredFilePath);
        }

        _db.ExpenseAttachments.Remove(attachment);
        await _db.SaveChangesAsync(cancellationToken);
        return NoContent();
    }

    private async Task<ExpenseAttachment?> FindAttachmentAsync(Guid expenseId, Guid attachmentId, CancellationToken cancellationToken)
    {
        var userId = User.FindFirstValue(ClaimTypes.NameIdentifier);
        if (string.IsNullOrWhiteSpace(userId))
        {
            return null;
        }

        return await _db.ExpenseAttachments
            .FirstOrDefaultAsync(
                attachment => attachment.Id == attachmentId
                    && attachment.ExpenseId == expenseId
                    && attachment.UserId == userId,
                cancellationToken);
    }

    private static AttachmentResponse ToResponse(ExpenseAttachment attachment) => new(
        attachment.Id,
        attachment.ExpenseId,
        attachment.FileName,
        attachment.ContentType,
        attachment.FileSize,
        attachment.UploadedAtUtc);
}
